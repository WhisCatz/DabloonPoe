// How the data scripts identify themselves to pathofexile.com: the app's real version (package.json)
// and its public contact page. The app's own requests do the same (USER_AGENT in src-tauri/src/trade.rs).
//
// GGG's rule (https://www.pathofexile.com/developer/docs, "User Agent") asks for
// "OAuth {$clientId}/{$version} (contact: {$contact}) ...". The "OAuth {$clientId}" part can't be met:
// DabloonPoe has no client id, as GGG doesn't take new applications at the moment, and a made-up one
// would be false. If GGG registers the app, the format must become "OAuth {clientId}/…".
import { readFileSync } from "node:fs";

const { version } = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));

export const GGG_USER_AGENT = `DabloonPoe/${version} (contact: https://github.com/WhisCatz/DabloonPoe) data build`;
