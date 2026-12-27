// Replace through server-side dependency injection for an external host policy.
// An empty tenant policy grants no access. A tenant operator must explicitly grant pairs.
async function authorizeFromPolicy(db, { principal, peerIds = [] }) {
  const result = await db.query("SELECT COALESCE(a.policy,t.policy) AS policy FROM tenants t JOIN applications a ON a.tenant_id=t.id WHERE t.id=$1 AND a.id=$2 AND t.status='active'", [principal.tenantId,principal.applicationId]);
  const pairs = result.rows[0]?.policy?.allowedPairs;
  return Array.isArray(pairs) && peerIds.length > 0 && peerIds.every(peer =>
    pairs.some(pair => Array.isArray(pair) && pair.length === 2 &&
      ((pair[0] === principal.sub && pair[1] === peer) || (pair[1] === principal.sub && pair[0] === peer))));
}
module.exports = { authorizeFromPolicy };
