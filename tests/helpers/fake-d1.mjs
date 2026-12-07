/*
 * D1 مزيّف: بيفهم الجُمَل التلاتة اللي الكود بيستخدمها بس (CREATE / INSERT upsert /
 * DELETE). التشغيل جوه async لكنه متزامن، فالحجز ذرّي زي D1 الحقيقية.
 */
export class FakeD1 {
  constructor() { this.claims = new Map(); this.calls = []; }
  prepare(sql) {
    const self = this;
    const stmt = {
      async run(...args) {
            self.calls.push({ sql: sql.replace(/\s+/g, " ").trim(), args });
            const s = sql.replace(/\s+/g, " ").trim();
            if (/^CREATE TABLE/i.test(s)) return { meta: { changes: 0 } };
            if (/^INSERT INTO slot_claims/i.test(s)) {
              const [uid, slot, token, at, staleBefore] = args;
              const key = `${uid}/${slot}`;
              const cur = self.claims.get(key);
              if (!cur) { self.claims.set(key, { uid, slot, token, at }); return { meta: { changes: 1 } }; }
              if (String(cur.at) < String(staleBefore)) {
                self.claims.set(key, { uid, slot, token, at });
                return { meta: { changes: 1 } };
              }
              return { meta: { changes: 0 } };
            }
            if (/^DELETE FROM slot_claims/i.test(s) && /token/.test(s)) {
              const [uid, slot, token] = args;
              const key = `${uid}/${slot}`;
              const cur = self.claims.get(key);
              if (cur && cur.token === token) { self.claims.delete(key); return { meta: { changes: 1 } }; }
              return { meta: { changes: 0 } };
            }
            if (/^DELETE FROM slot_claims/i.test(s)) {
              const [uid] = args;
              let n = 0;
              for (const [k, v] of [...self.claims]) if (v.uid === uid) { self.claims.delete(k); n++; }
              return { meta: { changes: n } };
            }
            throw new Error(`FakeD1: unsupported SQL: ${s}`);
      },
      bind(...args) { return { run: async () => stmt.run(...args) }; },
    };
    return stmt;
  }
}
