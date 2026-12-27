import React,{memo,useEffect,useRef,useState} from 'react';
import Markdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import {pages} from '../pages';
import {pageHref,remarkHeadingIds,resolveLink} from '../utils/content';

function Diagram({source}){
  const container=useRef(null),[status,setStatus]=useState('Loading diagram…');
  useEffect(()=>{
    let canceled=false,diagram;
    import('mermaid').then(async({default:mermaid})=>{
      if(canceled)return;
      mermaid.initialize({startOnLoad:false,securityLevel:'strict',theme:'dark'});
      diagram=mermaid.mount(container.current,source);
      await diagram.ready;
      if(!canceled)setStatus('');
    }).catch(()=>{if(!canceled){container.current?.replaceChildren();setStatus('Diagram unavailable. Expand the source below.');}});
    return()=>{canceled=true;diagram?.destroy();};
  },[source]);
  return <figure className="diagram"><div ref={container} data-testid="diagram" aria-label="Documentation diagram"/>{status&&<p role="status">{status}</p>}<details><summary>Diagram source</summary><pre><code>{source}</code></pre></details></figure>;
}

function CodeBlock({children}){
  const [copied,setCopied]=useState(false),[failed,setFailed]=useState(false);
  const language=children?.props?.className?.replace('language-','')||'text';
  const source=String(children?.props?.children||'').replace(/\n$/,'');
  if(language==='mermaid')return <Diagram source={source}/>;
  async function copy(){
    try{await navigator.clipboard.writeText(source);setCopied(true);setFailed(false);}
    catch{setFailed(true);}
  }
  return <div className="code-block"><div className="code-toolbar"><span>{language}</span><button aria-label="Copy code" onClick={copy}>{copied?'Copied':failed?'Select text to copy':'Copy'}</button></div><pre>{children}</pre></div>;
}

function Document({page,navigate}){
  function Link({href,children}){
    const target=resolveLink(href,page.source,pages);
    if(target.type==='external')return <a href={target.href} target="_blank" rel="noopener noreferrer">{children}<span className="external-arrow" aria-hidden="true"> ↗</span></a>;
    if(target.type==='page')return <a href={pageHref(target.id,target.anchor)} onClick={event=>navigate(event,target.id,target.anchor)}>{children}</a>;
    return <span className="source-reference" title={target.path?'Repository source: '+target.path:undefined}>{children}{target.path&&<span className="source-tag">source</span>}</span>;
  }
  const heading=Tag=>function Heading({children,node}){
    const id=node.properties.id;
    return <Tag id={id} tabIndex={Tag==='h1'?-1:undefined}>{children}<a className="heading-link" href={pageHref(page.id,id)} aria-label="Link to this section" onClick={event=>navigate(event,page.id,id)}>#</a></Tag>;
  };
  return <Markdown skipHtml remarkPlugins={[remarkGfm,remarkHeadingIds]} components={{
    a:Link,h1:heading('h1'),h2:heading('h2'),h3:heading('h3'),h4:heading('h4'),
    pre:CodeBlock,
    table:({children})=><div className="table-scroll" tabIndex="0" role="region" aria-label="Documentation table"><table>{children}</table></div>
  }}>{page.content}</Markdown>;
}

export default memo(Document);
