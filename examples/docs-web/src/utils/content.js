export function plainText(value){
  return value.replace(/\[([^\]]+)\]\([^)]*\)/g,'$1').replace(/[`*_~]/g,'').trim();
}

export function slug(value){
  return value.toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N}\s-]/gu,'').trim().replace(/\s+/g,'-');
}

function uniqueSlug(title,counts){
  const base=slug(title)||'section',count=counts.get(base)||0;counts.set(base,count+1);
  return count?base+'-'+count:base;
}

export function sections(markdown){
  const result=[],counts=new Map();let fence=null,current=null;
  for(const line of markdown.split(/\r?\n/)){
    const marker=/^\s{0,3}(`{3,}|~{3,})/.exec(line);
    if(marker){if(!fence)fence=marker[1];else if(marker[1][0]===fence[0]&&marker[1].length>=fence.length)fence=null;}
    const heading=!fence&&!marker&&/^\s{0,3}(#{1,6})\s+(.+?)\s*#*\s*$/.exec(line);
    if(heading){
      const title=plainText(heading[2]);current={title,level:heading[1].length,anchor:uniqueSlug(title,counts),body:''};result.push(current);
    }else if(current)current.body+=line+'\n';
  }
  return result;
}

export function remarkHeadingIds(){
  return tree=>{
    const counts=new Map();
    const text=node=>node.value||node.children?.map(text).join('')||'';
    function visit(node){
      if(node.type==='heading'){
        node.data||={};node.data.hProperties||={};node.data.hProperties.id=uniqueSlug(text(node),counts);
      }
      node.children?.forEach(visit);
    }
    visit(tree);
  };
}

function normalizePath(value){
  const result=[];
  for(const part of value.split('/')){if(part==='..')result.pop();else if(part&&part!=='.')result.push(part);}
  return result.join('/');
}

export function resolveLink(href,source,pages){
  if(!href)return {type:'text'};
  if(/^https?:\/\//i.test(href))return {type:'external',href};
  if(/^[a-z][a-z\d+.-]*:/i.test(href)||href.startsWith('//'))return {type:'text'};
  const [target,fragment='']=href.split('#');
  let anchor;try{anchor=decodeURIComponent(fragment);}catch{anchor=fragment;}
  if(!target)return {type:'page',id:pages.find(page=>page.source===source)?.id,anchor};
  let decoded;try{decoded=decodeURIComponent(target);}catch{return {type:'text'};}
  let path=normalizePath(source.split('/').slice(0,-1).join('/')+'/'+decoded);
  if(['CALLING_SYSTEM.md','CODEX_CALLING_SYSTEM.md','docs/CODEX_CALLING_SYSTEM.md'].includes(path))path='docs/CALLING_SYSTEM.md';
  const page=pages.find(item=>item.source===path);
  return page?{type:'page',id:page.id,anchor}:{type:'source',path};
}

export function searchPages(pages,query){
  const words=query.toLowerCase().trim().split(/\s+/).filter(Boolean);
  if(!words.length)return [];
  return pages.flatMap(page=>sections(page.content).map(section=>{
    const title=(page.title+' '+section.title).toLowerCase(),body=plainText(section.body).replace(/\s+/g,' ');
    const searchable=title+' '+body.toLowerCase();
    if(!words.every(word=>searchable.includes(word)))return null;
    const score=words.reduce((sum,word)=>sum+(title.includes(word)?10:1),0);
    const index=Math.max(0,body.toLowerCase().indexOf(words[0])-45);
    return {pageId:page.id,pageTitle:page.title,title:section.title,anchor:section.anchor,excerpt:body.slice(index,index+150),score};
  }).filter(Boolean)).sort((a,b)=>b.score-a.score).slice(0,10);
}

export function pageHref(id,anchor='',pathname=globalThis.location.pathname){
  return pathname+'?page='+encodeURIComponent(id)+(anchor?'#'+encodeURIComponent(anchor):'');
}
