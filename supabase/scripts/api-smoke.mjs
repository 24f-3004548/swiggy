#!/usr/bin/env node
// End-to-end API check against a running app backed by LOCAL Supabase.
// Usage: node supabase/scripts/api-smoke.mjs [baseUrl]   (default http://localhost:3000)
// Requires `supabase db reset` so the seeded test accounts exist.

const BASE = process.argv[2] ?? "http://localhost:3000";
const PASSWORD = "quad-local-test";
let failures = 0;

function client() {
  const jar = new Map();
  return async (path, { method = "GET", body } = {}) => {
    const headers = { origin: BASE };
    if (body !== undefined) headers["content-type"] = "application/json";
    if (jar.size) headers.cookie = [...jar].map(([k, v]) => `${k}=${v}`).join("; ");
    const res = await fetch(`${BASE}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      redirect: "manual",
    });
    for (const cookie of res.headers.getSetCookie()) {
      const [pair, ...attrs] = cookie.split(";");
      const index = pair.indexOf("=");
      const name = pair.slice(0, index).trim();
      const value = pair.slice(index + 1).trim();
      const expired = attrs.some((a) => /max-age=0\b/i.test(a.trim())) || value === "";
      if (expired) jar.delete(name);
      else jar.set(name, value);
    }
    return { status: res.status, body: await res.json().catch(() => null) };
  };
}

function check(label, condition, detail) {
  if (condition) console.log(`ok   ${label}`);
  else {
    failures += 1;
    console.log(`FAIL ${label}`, detail === undefined ? "" : JSON.stringify(detail));
  }
}

const anon = client();
const a = client();
const b = client();

let r = await anon("/api/session");
check("signed-out session reports account mode", r.body?.mode === "account" && !r.body.signedIn, r.body);
r = await anon("/api/cart?hubId=gate-2");
check("signed-out cart is 401", r.status === 401, r);
r = await anon("/api/catalog?hubId=gate-2");
check("signed-out catalog is public demo data", r.status === 200 && r.body.items.length > 0, r.status);

r = await a("/api/session", { method: "POST", body: { email: "student.a@quad.test", password: "wrong" } });
check("wrong password is 401 invalid_credentials", r.body?.error?.code === "invalid_credentials", r);
r = await a("/api/session", { method: "POST", body: { email: "student.a@quad.test", password: PASSWORD } });
check("student A signs in", r.status === 200 && r.body.signedIn, r);
r = await b("/api/session", { method: "POST", body: { email: "student.b@quad.test", password: PASSWORD } });
check("student B signs in", r.status === 200 && r.body.signedIn, r);

r = await a("/api/catalog?hubId=gate-2");
check("account catalog comes from the database", r.status === 200 && r.body.restaurants.length >= 2, r.status);
r = await a("/api/catalog?hubId=hostel-b");
check("Hostel B is empty", r.body?.restaurants?.length === 0, r.body);

r = await a("/api/cart?hubId=gate-2");
const version = r.body?.version;
check("A reads a cart", r.status === 200 && Number.isInteger(version), r);

r = await a("/api/cart", {
  method: "PUT",
  body: { hubId: "gate-2", version, lines: [{ itemId: "spicy-paneer-rice-bowl", quantity: 1 }] },
});
check("A saves the paneer bowl with a ₹180 solo quote", r.status === 200 && r.body.quote?.totalPaise === 18000, r);
check("version increments", r.body?.version === version + 1, r.body);

r = await a("/api/cart", {
  method: "PUT",
  body: { hubId: "gate-2", version, lines: [{ itemId: "veg-dum-biryani", quantity: 1 }] },
});
check("stale version is 409", r.status === 409 && r.body.error.code === "stale_version", r);

r = await a("/api/cart", {
  method: "PUT",
  body: {
    hubId: "gate-2",
    version: version + 1,
    lines: [{ itemId: "spicy-paneer-rice-bowl", quantity: 1, pricePaise: 1 }],
  },
});
check("client price is rejected", r.status === 400, r);

r = await a("/api/cart", {
  method: "PUT",
  body: { hubId: "gate-2", version: version + 1, lines: [{ itemId: "mutton-biryani", quantity: 1 }] },
});
check("unavailable item is rejected", r.body?.error?.code === "item_unavailable", r);

r = await b("/api/cart?hubId=gate-2");
check("B cannot see A's cart", r.status === 200 && r.body.lines.length === 0, r.body);

r = await a("/api/preferences", {
  method: "PUT",
  body: { campusId: "quad-demo-campus", hubId: "gate-2", dietary: "vegetarian", budgetPaise: 15000 },
});
check("A saves preferences", r.status === 200 && r.body.dietary === "vegetarian", r);
r = await b("/api/session");
check(
  "B does not see A's preferences",
  r.status === 200 && !(r.body.preferences?.dietary === "vegetarian" && r.body.preferences?.budgetPaise === 15000),
  r.body,
);

r = await a("/api/session", { method: "DELETE" });
check("A signs out", r.status === 200 && !r.body.signedIn, r);
r = await a("/api/cart?hubId=gate-2");
check("signed-out A cannot read the cart", r.status === 401, r);

r = await b("/api/cart", {
  method: "PUT",
  body: { hubId: "gate-2", version: 0, lines: [] },
});
check("B can still write after A signs out", r.status === 200 || r.status === 409, r);

console.log(failures ? `\n${failures} check(s) failed` : "\nall checks passed");
process.exit(failures ? 1 : 0);
