import React from "react";
import { FaUsers } from "react-icons/fa";

// "Who gets this": the same rules for the welcome offer and coupons (backend: services/Audience.js).
// Every rule that is filled in must match; all empty = every customer.

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const dayText = (d) => {
    const [y, m, dd] = String(d).split("-").map(Number);
    return y && m && dd ? `${dd} ${MONTHS[m - 1]} ${y}` : d;
};
const num = (v) => (v === "" || v === null || v === undefined ? null : Number(v));
const pad = (n) => String(n).padStart(2, "0");

/** Plain words for the rules, e.g. "Signed up 1 Dec 2026 – 31 Dec 2026 · Exactly 1 order". */
export function describeAudience(a = {}) {
    const parts = [];
    const mobiles = mobileList(a.Mobiles);
    if (mobiles.length) parts.push(mobiles.length === 1 ? `Only ${mobiles[0]}` : `Only ${mobiles.length} chosen customers`);
    if (a.SignupFrom && a.SignupTo) parts.push(`Signed up ${dayText(a.SignupFrom)} – ${dayText(a.SignupTo)}`);
    else if (a.SignupFrom) parts.push(`Signed up from ${dayText(a.SignupFrom)}`);
    else if (a.SignupTo) parts.push(`Signed up until ${dayText(a.SignupTo)}`);
    const min = num(a.MinOrders) || null;
    const max = num(a.MaxOrders);
    const n = (k) => `${k} order${k === 1 ? "" : "s"}`;
    if (max === 0) parts.push("New customers (no orders yet)");
    else if (min != null && max != null && min === max) parts.push(`Exactly ${n(min)}`);
    else if (min != null && max != null) parts.push(`${min}–${max} orders`);
    else if (min != null) parts.push(`At least ${n(min)}`);
    else if (max != null) parts.push(`At most ${n(max)}`);
    if (num(a.InactiveDays)) parts.push(`No order in the last ${num(a.InactiveDays)} days`);
    return parts.length ? parts.join(" · ") : "All customers";
}

// Same rules as the backend (services/Audience.js mobileList): commas, semicolons or new lines between
// numbers; spaces inside a number ("+91 98765 43210") are fine.
function splitMobiles(v) {
    let chunks = Array.isArray(v) ? v.map(String) : String(v || "").split(/[,;\n\r]+/);
    chunks = chunks.flatMap((c) => (c.replace(/\D/g, "").length > 12 ? c.trim().split(/\s+/) : [c]));
    return chunks.map((c) => c.trim()).filter(Boolean);
}
const tenDigits = (c) => { const d = c.replace(/\D/g, ""); return d.length >= 10 && d.length <= 12 ? d.slice(-10) : ""; };

export function mobileList(v) {
    return [...new Set(splitMobiles(v).map(tenDigits).filter((m) => /^[6-9]\d{9}$/.test(m)))];
}
export function badMobileEntry(v) {
    return splitMobiles(v).find((c) => !/^[6-9]\d{9}$/.test(tenDigits(c))) || null;
}

/** What to send to the backend (only the rules that are filled in). */
export function audienceForSave(a = {}) {
    const out = {};
    const mobiles = mobileList(a.Mobiles);
    if (mobiles.length) out.Mobiles = mobiles;
    ["SignupFrom", "SignupTo"].forEach((k) => { if (a[k]) out[k] = a[k]; });
    ["MinOrders", "MaxOrders", "InactiveDays"].forEach((k) => { if (num(a[k]) !== null) out[k] = num(a[k]); });
    return out;
}

function monthRange(ym) {
    const [y, m] = ym.split("-").map(Number);
    const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
    return { SignupFrom: `${y}-${pad(m)}-01`, SignupTo: `${y}-${pad(m)}-${pad(last)}` };
}

export default function AudienceEditor({ value, onChange, what = "this offer" }) {
    const a = value || {};
    const set = (patch) => onChange({ ...a, ...patch });
    const now = new Date();
    const thisMonth = `${now.getFullYear()}-${pad(now.getMonth() + 1)}`;
    const presets = [
        { label: "All customers", v: {} },
        { label: "New customers (no orders yet)", v: { MaxOrders: 0 } },
        { label: "Ordered exactly once", v: { MinOrders: 1, MaxOrders: 1 } },
        { label: "Signed up this month", v: monthRange(thisMonth) },
        { label: "No order in 30 days", v: { InactiveDays: 30 } },
        { label: "Specific customers", v: { Mobiles: a.Mobiles || "" }, focus: true },
    ];
    const box = { background: "#f8fafc", border: "1px solid #e2e8f0", borderRadius: 10, padding: 12 };
    const lab = { fontWeight: 600, fontSize: "0.8rem", color: "#334155", marginBottom: 2, display: "block" };
    const mobiles = mobileList(a.Mobiles);
    const badMobile = badMobileEntry(a.Mobiles);

    return (
        <div style={box}>
            <div style={{ display: "flex", alignItems: "center", gap: 8, fontWeight: 700, marginBottom: 8 }}>
                <FaUsers color="#047857" /> Who gets {what}
            </div>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginBottom: 10 }}>
                {presets.map((p) => (
                    <button key={p.label} type="button" className="btn btn-sm btn-outline-success"
                        onClick={() => onChange({ ...p.v })}>{p.label}</button>
                ))}
            </div>

            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: 10 }}>
                <div>
                    <span style={lab}>Signed up from</span>
                    <input type="date" className="form-control form-control-sm" value={a.SignupFrom || ""} onChange={(e) => set({ SignupFrom: e.target.value })} />
                </div>
                <div>
                    <span style={lab}>Signed up until</span>
                    <input type="date" className="form-control form-control-sm" value={a.SignupTo || ""} onChange={(e) => set({ SignupTo: e.target.value })} />
                </div>
                <div>
                    <span style={lab}>…or a whole month</span>
                    <input type="month" className="form-control form-control-sm" onChange={(e) => e.target.value && set(monthRange(e.target.value))} />
                </div>
                <div>
                    <span style={lab}>Orders placed: at least</span>
                    <input type="number" min="0" className="form-control form-control-sm" placeholder="any" value={a.MinOrders ?? ""} onChange={(e) => set({ MinOrders: e.target.value })} />
                </div>
                <div>
                    <span style={lab}>Orders placed: at most</span>
                    <input type="number" min="0" className="form-control form-control-sm" placeholder="any" value={a.MaxOrders ?? ""} onChange={(e) => set({ MaxOrders: e.target.value })} />
                </div>
                <div>
                    <span style={lab}>No order in the last (days)</span>
                    <input type="number" min="0" className="form-control form-control-sm" placeholder="any" value={a.InactiveDays ?? ""} onChange={(e) => set({ InactiveDays: e.target.value })} />
                </div>
            </div>

            <div style={{ marginTop: 10 }}>
                <span style={lab}>Only these customers (mobile numbers, one per line or comma separated; empty = anyone)</span>
                <textarea className="form-control form-control-sm" rows={2} placeholder="e.g. 9876543210, 9123456780"
                    value={Array.isArray(a.Mobiles) ? a.Mobiles.join("\n") : a.Mobiles || ""}
                    onChange={(e) => set({ Mobiles: e.target.value })} />
                {(mobiles.length > 0 || badMobile) && (
                    <div style={{ fontSize: "0.75rem", color: badMobile ? "#b91c1c" : "#64748b", marginTop: 2 }}>
                        {badMobile ? `${badMobile} is not a valid 10-digit mobile number` : `${mobiles.length} customer${mobiles.length === 1 ? "" : "s"}`}
                    </div>
                )}
            </div>

            <div style={{ marginTop: 10, fontSize: "0.85rem" }}>
                <b>Applies to:</b> <span style={{ color: "#047857", fontWeight: 600 }}>{describeAudience(a)}</span>
                <div style={{ color: "#64748b", fontSize: "0.75rem" }}>
                    Every rule you fill in must match. Cancelled and returned orders are not counted.
                </div>
            </div>
        </div>
    );
}
