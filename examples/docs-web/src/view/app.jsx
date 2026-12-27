import React,{useCallback,useEffect,useMemo,useRef,useState} from 'react';
import Document from '../components/markdown';
import {groups,pages} from '../pages';
import {pageHref,searchPages,sections} from '../utils/content';

function readLocation(){
  const id=new URLSearchParams(location.search).get('page')||'overview';
  let anchor;try{anchor=decodeURIComponent(location.hash.slice(1));}catch{anchor='';}
  return {id,anchor};
}

export default function App(){
  const [route,setRoute]=useState(readLocation),[query,setQuery]=useState(''),[menu,setMenu]=useState(false);
  const input=useRef(null),article=useRef(null),initialNavigation=useRef(true);
  const page=pages.find(item=>item.id===route.id);
  const results=useMemo(()=>searchPages(pages,query),[query]);
  const headings=useMemo(()=>page?sections(page.content).filter(item=>item.level===2||item.level===3):[],[page]);
  const navigate=useCallback((event,id,anchor='')=>{
    if(event&&(event.button!==0||event.metaKey||event.ctrlKey||event.shiftKey||event.altKey))return;
    event?.preventDefault();
    globalThis.history.pushState(null,'',pageHref(id,anchor));
    setRoute({id,anchor});setMenu(false);setQuery('');
  },[]);
  useEffect(()=>{
    const pop=()=>{setRoute(readLocation());setMenu(false);setQuery('');};
    const key=event=>{
      if((event.ctrlKey||event.metaKey)&&event.key.toLowerCase()==='k'){event.preventDefault();input.current?.focus();}
      if(event.key==='Escape'){setQuery('');setMenu(false);input.current?.blur();}
    };
    globalThis.addEventListener('popstate',pop);globalThis.addEventListener('keydown',key);
    return()=>{globalThis.removeEventListener('popstate',pop);globalThis.removeEventListener('keydown',key);};
  },[]);
  useEffect(()=>{
    document.title=(page?.title||'Page not found')+' · Calling docs';
    const focusDocument=!initialNavigation.current;initialNavigation.current=false;
    // Navigation is state-driven, so no server rewrites are needed for deep links.
    const timer=setTimeout(()=>{
      const element=route.anchor?document.getElementById(route.anchor):article.current;
      element?.scrollIntoView({block:'start'});
      if(!route.anchor&&focusDocument)article.current?.focus({preventScroll:true});
    },0);
    return()=>clearTimeout(timer);
  },[route,page]);
  function download(){
    if(!page)return;
    const url=URL.createObjectURL(new Blob([page.download],{type:page.source.endsWith('.yaml')?'text/yaml':'text/markdown'}));
    const link=document.createElement('a');link.href=url;link.download=page.source.split('/').at(-1);link.click();
    setTimeout(()=>URL.revokeObjectURL(url),1000);
  }
  const next=page&&pages[pages.indexOf(page)+1],previous=page&&pages[pages.indexOf(page)-1];
  return <div className="docs-shell">
    <a className="skip-link" href="#document">Skip to content</a>
    <header className="topbar">
      <a className="brand" href={pageHref('overview')} onClick={event=>navigate(event,'overview')}><span className="brand-mark">◉</span><strong>calling<span> / docs</span></strong></a>
      <span className="release-tag">SDK 0.1.0 <span>private</span></span>
      <div className="search-shell" onBlur={event=>{if(!event.currentTarget.contains(event.relatedTarget))setQuery('');}}>
        <label className="search-field"><span aria-hidden="true">⌕</span><input ref={input} type="search" aria-label="Search documentation" placeholder="Search the docs…" value={query} onChange={event=>setQuery(event.target.value)} onKeyDown={event=>{if(event.key==='Enter'&&results[0])navigate(null,results[0].pageId,results[0].anchor);}}/><kbd>Ctrl K</kbd></label>
        {query.trim()&&<div className="search-results" aria-label="Search results"><div className="search-meta">{results.length?results.length+' matching sections':'No matching sections'}</div>{results.map(result=><a key={result.pageId+result.anchor} href={pageHref(result.pageId,result.anchor)} onClick={event=>navigate(event,result.pageId,result.anchor)}><small>{result.pageTitle}</small><strong>{result.title}</strong><span>{result.excerpt}</span></a>)}</div>}
      </div>
      <a className="top-link" href={pageHref('platforms')} onClick={event=>navigate(event,'platforms')}>Supported platforms <span>↗</span></a>
      <button className="menu-button" aria-label={menu?'Close navigation':'Open navigation'} aria-expanded={menu} aria-controls="docs-navigation" onClick={()=>setMenu(!menu)}>{menu?'✕':'☰'}</button>
    </header>
    <div className="docs-layout">
      <nav id="docs-navigation" className={'sidebar '+(menu?'open':'')} aria-label="Documentation">
        <div className="sidebar-intro"><span className="small-label">DEVELOPER PLATFORM</span><p>Calling for your application.</p></div>
        {groups.map(group=><div className="nav-group" key={group}><h2>{group}</h2>{pages.filter(item=>item.group===group).map(item=><a key={item.id} className={item.id===route.id?'selected':''} aria-current={item.id===route.id?'page':undefined} href={pageHref(item.id)} onClick={event=>navigate(event,item.id)}>{item.title}</a>)}</div>)}
        <div className="sidebar-foot"><span className="status-dot"/> Independent · self-hosted</div>
      </nav>
      {menu&&<button className="navigation-scrim" aria-label="Close navigation backdrop" onClick={()=>setMenu(false)}/>}
      <main id="document" className="document" ref={article} tabIndex="-1">
        <div className="document-toolbar"><span>{page?.group||'Documentation'} <span>/</span> {page?.title||'Not found'}</span>{page&&<button onClick={download} aria-label="Download document">↓ <span>Download {page.source.endsWith('.yaml')?'schema':'Markdown'}</span></button>}</div>
        <div className="release-note"><span className="status-dot"/><p>Integrate calling with your own users, backend and interface. Keep application API keys on your server and pass scoped user tokens to the SDK.</p></div>
        {page?.id==='overview'&&<div className="welcome"><div className="small-label">STANDALONE API + JAVASCRIPT SDKs</div><h2>Bring your application.<br/><span>We handle the calling.</span></h2><p>Connect authenticated users through your backend and build your own calling experience.</p><div className="welcome-actions"><a className="primary-link" href={pageHref('integration')} onClick={event=>navigate(event,'integration')}>Start integrating <span>→</span></a><a href={pageHref('rest-api')} onClick={event=>navigate(event,'rest-api')}>Explore the API →</a></div><div className="flow-strip"><span><b>01</b> Backend API key</span><i>→</i><span><b>02</b> Scoped user token</span><i>→</i><span><b>03</b> Client SDK</span></div></div>}
        <article className="markdown-content" data-testid="documentation-content">
          {page?<Document key={page.id} page={page} navigate={navigate}/>:<><h1>Page not found</h1><p>This documentation page does not exist.</p><a href={pageHref('overview')} onClick={event=>navigate(event,'overview')}>Back to overview</a></>}
        </article>
        {page&&<div className="document-pager">{previous?<a href={pageHref(previous.id)} onClick={event=>navigate(event,previous.id)}><small>← Previous</small><strong>{previous.title}</strong></a>:<span/>}{next&&<a href={pageHref(next.id)} onClick={event=>navigate(event,next.id)}><small>Next →</small><strong>{next.title}</strong></a>}</div>}
        <footer>Calling documentation <span>Markdown is the source of truth · API keys stay on your backend</span></footer>
      </main>
      <aside className="page-outline" aria-label="On this page"><span className="small-label">ON THIS PAGE</span><nav>{headings.slice(0,35).map(heading=><a key={heading.anchor} className={(heading.level===3?'nested ':'')+(heading.anchor===route.anchor?'active':'')} href={pageHref(route.id,heading.anchor)} onClick={event=>navigate(event,route.id,heading.anchor)}>{heading.title}</a>)}</nav><div className="outline-note"><strong>Build independently.</strong><p>Your users and authentication stay in your application. Keep long-lived credentials on your server.</p></div></aside>
    </div>
  </div>;
}
