import { jsPDF } from "jspdf";
import { loadInterFont } from "./reportPdf";
import type { ProductionDocument } from "./productionDocuments";

export type PaperSize="letter"|"a4";
/** The browser downloads a standalone PDF; no project data is sent to a PDF service. */
export async function createProductionPdf(model:ProductionDocument,paper:PaperSize):Promise<jsPDF>{
  const pdf=new jsPDF({format:paper,unit:"mm",orientation:"portrait"});
  await loadInterFont(pdf);
  renderProductionPdf(pdf,model,"Inter");
  return pdf;
}
/** Exposed for pagination tests with the built-in font. */
export function renderProductionPdf(pdf:jsPDF,model:ProductionDocument,font:string){
  const w=pdf.internal.pageSize.getWidth(),h=pdf.internal.pageSize.getHeight(),margin=13,bodyW=w-2*margin,bottom=h-18;
  let y=margin;
  const style=(size:number,bold=false)=>{pdf.setFont(font,bold?"bold":"normal");pdf.setFontSize(size);pdf.setTextColor(22,30,40);};
  const split=(text:string,width:number,size:number,bold=false):string[]=>{style(size,bold);return pdf.splitTextToSize(text,width) as string[];};
  const lineHeight=(size:number)=>size*0.3528*1.35;
  const block=(text:string,size:number,bold=false,gap=2)=>{
    if(!text)return;const lines=split(text,bodyW,size,bold),lh=lineHeight(size);
    for(const line of lines){if(y+lh>bottom){pdf.addPage();y=margin;}style(size,bold);pdf.text(line,margin,y+size*0.3528);y+=lh;}y+=gap;
  };
  const header=(continuation=false)=>{
    y=margin;
    block(continuation?split(model.project,bodyW,18,true)[0]:model.project,18,true,1);
    block(model.title+(continuation?" — continued":""),13,true,2);
    if(!continuation){block(model.metadata.join("  |  "),9,false,2);block(model.scope,9,false,2);block(model.notice,9,false,4);}
    else block(split(model.scope,bodyW,9)[0]??"",9,false,2);
    pdf.setDrawColor(125,135,145);pdf.line(margin,y,w-margin,y);y+=4;
  };
  const nextPage=()=>{pdf.addPage();header(true);};
  const widths=model.columns.map(c=>bodyW*c.width/model.columns.reduce((n,x)=>n+x.width,0));
  const tableHeader=()=>{
    const cells=model.columns.map((c,i)=>split(c.label,widths[i]-3,8,true)),lh=lineHeight(8),rh=Math.max(...cells.map(c=>c.length))*lh+3;
    pdf.setFillColor(235,239,243);pdf.rect(margin,y,bodyW,rh,"F");let x=margin;
    style(8,true);cells.forEach((ls,i)=>{pdf.text(ls,x+1.5,y+3.4,{lineHeightFactor:1.35});x+=widths[i];});y+=rh;
  };
  header();
  if(!model.sections.length)block("No matching items.",12);
  model.sections.forEach((section,index)=>{
    if(index>0 && (model.pagePerSection||y>bottom-35))nextPage();
    if(section.label){
      // Each sign occupies its own page. Escape doesn't matter in PDF; text is literal.
      y=Math.max(y,45);block(section.title,35,true,8);block(section.description??"",19,false,6);return;
    }
    if(y>bottom-34)nextPage();
    block(section.title,15,true,1);block(section.description??"",9,false,2);
    if(y>bottom-14)nextPage();
    tableHeader();
    const size=9,lh=lineHeight(size);
    for(const row of section.lines){
      const cells=row.cells.map((c,i)=>split(c,Math.max(2,widths[i]-3),size));
      let offset=0;const max=Math.max(1,...cells.map(c=>c.length));
      while(offset<max){
        const available=Math.floor((bottom-y-3)/lh);
        if(available<1){nextPage();block(split(section.title+" — continued",bodyW,13,true)[0],13,true,2);tableHeader();continue;}
        const take=Math.min(max-offset,available);
        const rowH=take*lh+3;let x=margin;
        cells.forEach((ls,i)=>{style(size);const piece=ls.slice(offset,offset+take);if(piece.length)pdf.text(piece,x+1.5,y+3.7,{lineHeightFactor:1.35});x+=widths[i];});
        pdf.setDrawColor(199,204,210);pdf.line(margin,y+rowH,w-margin,y+rowH);y+=rowH;offset+=take;
        if(offset<max){nextPage();block(split(section.title+" — continued",bodyW,13,true)[0],13,true,2);tableHeader();}
      }
    }
    y+=4;
    if(model.checklist){if(y>bottom-10)nextPage();block("Checked by: _________________________   Date: ______________",10,false,4);}
  });
  const total=pdf.getNumberOfPages();
  for(let i=1;i<=total;i++){pdf.setPage(i);style(8);pdf.setDrawColor(170);pdf.line(margin,h-13,w-margin,h-13);pdf.text("Uplink Production Planner · Snapshot",margin,h-8);pdf.text(i+" / "+total,w-margin,h-8,{align:"right"});}
  pdf.setProperties({title:model.project+" — "+model.title,creator:"Uplink Production Planner"});
}
