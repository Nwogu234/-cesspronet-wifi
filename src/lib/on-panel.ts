// A lodge sells codes only once its router is on the panel (CLEMENCE, 27 Dec): never sell a code that no router
// can honour. "On the panel" = the lodge's router has a router key, i.e. it has reported or joined at least once.
// A router that is briefly offline still counts: guests can use their codes without the panel link.
// SQL condition for a lodge row aliased "l". Used on the shop page, at checkout and for CessPoints rewards.
export const LODGE_ON_PANEL = `exists (select 1 from routers rt where rt.lodge_id = l.id and rt.agent_token_hash is not null)`;
