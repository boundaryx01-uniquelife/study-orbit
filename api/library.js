import { libraryProxy } from "../lib/library-proxy.js";
import { requireUser, LOGIN_REQUIRED } from "../lib/require-user.js";

export default async function handler(req, res) {
  if (!(await requireUser(req.headers.authorization))) {
    res.status(401).json(LOGIN_REQUIRED);
    return;
  }
  const params = new URLSearchParams(Object.entries(req.query || {}).map(([k, v]) => [k, Array.isArray(v) ? v[0] : v]));
  const { status, body } = await libraryProxy(params);
  res.status(status).json(body);
}
