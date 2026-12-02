import { libraryProxy } from "../lib/library-proxy.js";

export default async function handler(req, res) {
  const params = new URLSearchParams(Object.entries(req.query || {}).map(([k, v]) => [k, Array.isArray(v) ? v[0] : v]));
  const { status, body } = await libraryProxy(params);
  res.status(status).json(body);
}
