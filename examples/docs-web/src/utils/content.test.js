import {test} from 'node:test';
import assert from 'node:assert/strict';
import {pageHref,remarkHeadingIds,resolveLink,searchPages,sections} from './content.js';

test('section indexing ignores fenced headings and gives duplicate headings stable anchors',()=>{
  const content='# Guide\n\n## API `keys`\nfirst\n```js\n## not a heading\n```\n## API keys\nsecond';
  const found=sections(content);
  assert.deepEqual(found.map(section=>section.anchor),['guide','api-keys','api-keys-1']);
  const tree={children:[{type:'heading',children:[{value:'API '},{children:[{value:'keys'}]}]},{type:'heading',children:[{value:'API keys'}]}]};
  remarkHeadingIds()(tree);assert.equal(tree.children[0].data.hProperties.id,'api-keys');assert.equal(tree.children[1].data.hProperties.id,'api-keys-1');
});

test('document links route to known pages while source files and unsafe schemes are never fetched',()=>{
  const pages=[{id:'integration',source:'docs/integration.md'},{id:'overview',source:'README.md'},{id:'spec',source:'docs/CALLING_SYSTEM.md'}];
  assert.deepEqual(resolveLink('../README.md#Setup','docs/integration.md',pages),{type:'page',id:'overview',anchor:'Setup'});
  assert.deepEqual(resolveLink('CALLING_SYSTEM.md','README.md',pages),{type:'page',id:'spec',anchor:''});
  assert.deepEqual(resolveLink('#scope','docs/integration.md',pages),{type:'page',id:'integration',anchor:'scope'});
  for(const href of ['javascript:alert(1)','data:text/html,bad','//other.example'])assert.equal(resolveLink(href,'README.md',pages).type,'text');
  assert.equal(resolveLink('../.env','docs/integration.md',pages).type,'source');
  assert.equal(pageHref('web-sdk','track handles','/docs/'),'/docs/?page=web-sdk#track%20handles');
});

test('search matches across section titles and bodies without returning unrelated sections',()=>{
  const pages=[{id:'keys',title:'API keys',content:'# Keys\n## Token exchange\nUse a server credential with ttlSeconds.\n## Rotation\nGenerate a replacement.'}];
  const results=searchPages(pages,'TOKEN ttlSeconds');assert.equal(results.length,1);assert.equal(results[0].anchor,'token-exchange');
  assert.deepEqual(searchPages(pages,'does not exist'),[]);assert.deepEqual(searchPages(pages,'  '),[]);
});
