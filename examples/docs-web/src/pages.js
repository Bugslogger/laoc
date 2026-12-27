import overview from '../../../docs/sdk/overview.md?raw';
import platforms from '../../../docs/sdk/platforms.md?raw';
import architecture from '../../../docs/sdk/architecture.md?raw';
import integration from '../../../docs/integration.md?raw';
import authentication from '../../../docs/sdk/authentication.md?raw';
import web from '../../../docs/sdk/web.md?raw';
import native from '../../../docs/sdk/react-native.md?raw';
import local from '../../../docs/sdk/local.md?raw';
import packaging from '../../../docs/sdk/packaging.md?raw';
import webhooks from '../../../docs/sdk/webhooks.md?raw';
import migration from '../../../docs/sdk/migration.md?raw';
import openapi from '../../../docs/openapi.yaml?raw';
import asyncapi from '../../../docs/asyncapi.yaml?raw';

// Explicit public content only: internal project notes never enter this bundle.
const entries=[
  ['overview','What is the SDK?','Introduction','docs/sdk/overview.md',overview],
  ['platforms','Supported platforms','Introduction','docs/sdk/platforms.md',platforms],
  ['architecture','Architecture','Introduction','docs/sdk/architecture.md',architecture],
  ['integration','Integration guide','Integration','docs/integration.md',integration],
  ['api-keys','API keys & tokens','Integration','docs/sdk/authentication.md',authentication],
  ['web-sdk','Web SDK','SDKs','docs/sdk/web.md',web],
  ['mobile','React Native','SDKs','docs/sdk/react-native.md',native],
  ['local','Local LAN calling','SDKs','docs/sdk/local.md',local],
  ['packaging','Install packages','SDKs','docs/sdk/packaging.md',packaging],
  ['webhooks','Signed webhooks','Integration','docs/sdk/webhooks.md',webhooks],
  ['migration','Provider migration','Integration','docs/sdk/migration.md',migration],
  ['rest-api','REST API schema','Reference','docs/openapi.yaml','# REST API schema\n\nDownload the OpenAPI schema using the page download button. The [integration guide](integration.md#6-rest-endpoint-reference) explains authentication and supported endpoints.\n\n```yaml\n'+openapi+'\n```'],
  ['signaling','Socket.IO schema','Reference','docs/asyncapi.yaml','# Socket.IO schema\n\nDownload the AsyncAPI schema using the page download button. Use [the signaling guide](integration.md#7-websocket-signaling-for-api-only-integrations) for the implemented Socket.IO contract. Reserved event names do not imply implemented support.\n\n```yaml\n'+asyncapi+'\n```']
];

export const pages=entries.map(([id,title,group,source,content])=>{
  if(typeof content!=='string')throw new Error('Documentation source missing: '+source);
  return {id,title,group,source,content,download:source==='docs/openapi.yaml'?openapi:source==='docs/asyncapi.yaml'?asyncapi:content};
});
export const groups=[...new Set(pages.map(page=>page.group))];
