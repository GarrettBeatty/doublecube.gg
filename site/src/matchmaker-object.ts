import { DurableObject } from "cloudflare:workers";

/** Will hold the list of people looking for an opponent. Cloudflare has to know the class before anything uses it. */
export class MatchmakerObject extends DurableObject {}
