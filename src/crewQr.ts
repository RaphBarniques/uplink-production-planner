import QRCode from "../vendor/qrcode.mjs";
export function crewQrMatrix(url:string):boolean[][]{
  // Share URLs consist of ASCII origin, route and hex fragment.
  const qr=new QRCode(-1,0); // M error correction, automatic version
  qr.addData(url);qr.make();
  return Array.from({length:qr.getModuleCount()},(_,row)=>Array.from({length:qr.getModuleCount()},(_,col)=>qr.isDark(row,col)));
}
type QrSheet={stage:string;url:string;expiry:string};
export async function downloadCrewQrBatch(project:string,sheets:QrSheet[]){
  if(!sheets.length)return;
  const {jsPDF}=await import("jspdf");
  const pdf=new jsPDF({format:"letter",unit:"mm",orientation:"portrait"});
  for(const [index,{stage,url,expiry}] of sheets.entries()){
    if(index)pdf.addPage();
    const w=pdf.internal.pageSize.getWidth(),size=82,top=64;
    const matrix=crewQrMatrix(url),step=size/(matrix.length+8),x=(w-size)/2+4*step,y=top+4*step;
    pdf.setFontSize(19);pdf.text(pdf.splitTextToSize(project,w-26).slice(0,2),w/2,20,{align:"center"});
    pdf.setFontSize(15);pdf.text(pdf.splitTextToSize(stage,w-26),w/2,42,{align:"center"});
    pdf.setFillColor(255,255,255);pdf.rect((w-size)/2,top,size,size,"F");pdf.setFillColor(0,0,0);
    matrix.forEach((r,i)=>r.forEach((dark,j)=>{if(dark)pdf.rect(x+j*step,y+i*step,step,step,"F");}));
    pdf.setFontSize(12);pdf.text("Scan with your phone. Enter your name to update the checklist.",w/2,158,{align:"center"});
    pdf.text("Expires: "+expiry,w/2,168,{align:"center"});
    pdf.setFontSize(9);pdf.text(pdf.splitTextToSize(url,w-26),w/2,182,{align:"center"});
    pdf.setFontSize(10);pdf.text("Anyone with this link can update the listed phases. Share with your crew only.",w/2,205,{align:"center"});
  }
  pdf.save((project+" - Crew QR codes").replace(/[\\/:*?"<>|]/g,"_")+".pdf");
}
export const downloadCrewQr=(project:string,stage:string,url:string,expiry:string)=>downloadCrewQrBatch(project,[{stage,url,expiry}]);
