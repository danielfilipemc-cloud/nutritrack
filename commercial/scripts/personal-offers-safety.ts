import assert from 'node:assert/strict';
export const offersTarget='http://127.0.0.1:63321',offersContainer='supabase_db_aura-nutrition-offers-local',offersGateway='supabase_kong_aura-nutrition-offers-local';
/** Exact disposable loopback stack only. Any cloud, staging or shared override is refused. */
export function assertOffersRuntime(status:Record<string,string>,env:Record<string,string|undefined>){
 assert.equal(env.AURA_OFFERS_CONFIRM,'aura-nutrition-offers-local');assert.equal(status.API_URL,offersTarget);assert.equal(status.MAILPIT_URL,'http://127.0.0.1:63324');
 const database=new URL(status.DB_URL);assert.equal(database.protocol,'postgresql:');assert.equal(database.hostname,'127.0.0.1');assert.equal(database.port,'63322');assert.equal(database.pathname,'/postgres');assert.equal(database.search,'');
 assert.ok(status.SECRET_KEY||status.SERVICE_ROLE_KEY);assert.ok(status.PUBLISHABLE_KEY||status.ANON_KEY);
 for(const name of ['AURA_E2E_LIVE','AURA_E2E_AUTH','AURA_STAGING_APPROVAL_FILE','DATABASE_URL','SUPABASE_URL','NEXT_PUBLIC_SUPABASE_URL','DOCKER_HOST','DOCKER_CONTEXT','DOCKER_TLS_VERIFY','DOCKER_CERT_PATH'])assert.ok(!env[name],`Override forbidden: ${name}`);
}
