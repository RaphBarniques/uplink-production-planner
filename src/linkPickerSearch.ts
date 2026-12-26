export interface LinkPickerOption {
  id: string;
  label: string;
  detail?: string;
  keywords?: string;
}

/** Ranked, token-based search; keeps IDs and labels intact for exact linking. */
export function searchLinkOptions(options: readonly LinkPickerOption[], query: string, limit = 20) {
  const words=query.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
  const seen=new Set<string>();
  const matches=options.flatMap((option,index)=>{
    if(!option.id||seen.has(option.id))return [];
    seen.add(option.id);
    const label=option.label.toLocaleLowerCase();
    const haystack=[label,option.detail,option.keywords].filter(Boolean).join(" ").toLocaleLowerCase();
    if(!words.every(word=>haystack.includes(word)))return [];
    const score=words.length?(label===words.join(" ")?1000:label.startsWith(words.join(" "))?100:0)+words.filter(word=>label.includes(word)).length*10:0;
    return [{option,index,score}];
  }).sort((a,b)=>b.score-a.score||a.index-b.index);
  return {total:matches.length,options:matches.slice(0,limit).map(m=>m.option)};
}
