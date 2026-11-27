import React, { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { toast } from "react-toastify";
import TopNav from "../../Navbar/topNav";
import SideNav from "../../Navbar/sideNav";
import dashboardclasses from "../dashboard.module.css";
import { Services } from "../../../Services";
import ReferralSettingsTab from "../Settings/ReferralSettingsTab";

// Referrals: everything about refer-and-earn in one place.
//   Overview · Who referred whom · Top referrers · Reward rules & history
const TABS = [
    ["people", "Who referred whom"],
    ["referrers", "Top referrers"],
    ["rules", "Reward rules & history"],
];
const STATES = [
    ["all", "All"],
    ["rewarded", "Rewarded"],
    ["waiting", "Waiting for first order"],
    ["unknown", "Code not found"],
];
const STATE_STYLE = {
    rewarded: { label: "Rewarded", bg: "#dcfce7", fg: "#15803d" },
    waiting: { label: "Waiting for first order", bg: "#fef3c7", fg: "#b45309" },
    unknown: { label: "Code not found", bg: "#f1f5f9", fg: "#475569" },
};
const PAGE = 25;

const rupees = (n) => `₹${(Number(n) || 0).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
// "NA" is stored when a name was skipped at sign-up.
const name = (f, l) => [f, l].map((x) => String(x || "").trim()).filter((x) => x && x.toUpperCase() !== "NA").join(" ") || "No name";
const day = (v) => {
    if (!v) return "—";
    const d = new Date(v);
    return isNaN(d) ? "—" : d.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });
};

const card = { background: "#fff", border: "1px solid #e2e8f0", borderRadius: 12, padding: "14px 16px" };
const th = { padding: "10px 12px", fontSize: "0.75rem", fontWeight: 700, color: "#475569", textTransform: "uppercase", letterSpacing: "0.03em", textAlign: "left", background: "#f8fafc", borderBottom: "1px solid #e2e8f0" };
const td = { padding: "10px 12px", fontSize: "0.88rem", color: "#0f172a", borderBottom: "1px solid #f1f5f9", verticalAlign: "top" };
const chip = (on) => ({
    border: `1px solid ${on ? "#0e9f6e" : "#cbd5e1"}`, background: on ? "#ecfdf5" : "#fff", color: on ? "#047857" : "#475569",
    borderRadius: 999, padding: "6px 14px", fontWeight: 600, fontSize: "0.84rem", cursor: "pointer",
});

function Stat({ label, value, hint, color }) {
    return (
        <div style={card}>
            <div style={{ fontSize: "0.78rem", fontWeight: 700, color: "#64748b" }}>{label}</div>
            <div style={{ fontSize: "1.6rem", fontWeight: 800, color: color || "#0f172a", lineHeight: 1.2, marginTop: 4 }}>{value}</div>
            {hint && <div style={{ fontSize: "0.78rem", color: "#94a3b8", marginTop: 2 }}>{hint}</div>}
        </div>
    );
}

function Pager({ page, total, onPage }) {
    const pages = Math.max(1, Math.ceil(total / PAGE));
    if (total <= PAGE) return null;
    return (
        <div style={{ display: "flex", alignItems: "center", gap: 10, justifyContent: "flex-end", marginTop: 12 }}>
            <span style={{ color: "#64748b", fontSize: "0.85rem" }}>
                {(page - 1) * PAGE + 1}–{Math.min(page * PAGE, total)} of {total}
            </span>
            <button type="button" className="btn btn-sm btn-outline-secondary" disabled={page <= 1} onClick={() => onPage(page - 1)}>Previous</button>
            <button type="button" className="btn btn-sm btn-outline-secondary" disabled={page >= pages} onClick={() => onPage(page + 1)}>Next</button>
        </div>
    );
}

function Referrals() {
    const navigate = useNavigate();
    const [params, setParams] = useSearchParams();
    const tab = TABS.some(([k]) => k === params.get("tab")) ? params.get("tab") : "people";
    const setTab = (k) => setParams({ tab: k }, { replace: true });
    const token = { Authorization: `token ${sessionStorage.getItem("token")}` };

    const handleAuth = (res) => {
        if (res && res.Message === "Token expired") navigate("/");
    };

    // ---- overview
    const [overview, setOverview] = useState(null);
    const loadOverview = useCallback(() => {
        Services.getReferralOverview("GET", null, token)
            .then((res) => {
                if (res.Status === 1) setOverview(res);
                else { toast.error(res.Message || "Could not load referral totals"); handleAuth(res); }
            })
            .catch(() => toast.error("Could not load referral totals"));
        // eslint-disable-next-line
    }, []);
    useEffect(() => { loadOverview(); }, [loadOverview]);

    // ---- who referred whom
    const [state, setState] = useState("all");
    const [search, setSearch] = useState("");
    const [query, setQuery] = useState("");
    const [referrer, setReferrer] = useState(null); // { UserID, label } when filtered from Top referrers
    const [page, setPage] = useState(1);
    const [rows, setRows] = useState([]);
    const [total, setTotal] = useState(0);
    const [loading, setLoading] = useState(false);
    const debounce = useRef(null);
    const onSearch = (v) => {
        setSearch(v);
        clearTimeout(debounce.current);
        debounce.current = setTimeout(() => { setPage(1); setQuery(v.trim()); }, 350);
    };
    useEffect(() => {
        if (tab !== "people") return;
        setLoading(true);
        const qs = new URLSearchParams({ status: state, page: String(page), limit: String(PAGE) });
        if (query) qs.set("search", query);
        if (referrer) qs.set("referrer", String(referrer.UserID));
        Services.getReferralList("GET", null, token, qs.toString())
            .then((res) => {
                setLoading(false);
                if (res.Status === 1) { setRows(res.Referrals || []); setTotal(res.Total || 0); }
                else { toast.error(res.Message || "Could not load referrals"); handleAuth(res); }
            })
            .catch(() => { setLoading(false); toast.error("Could not load referrals"); });
        // eslint-disable-next-line
    }, [tab, state, query, referrer, page]);

    // ---- top referrers
    const [rSearch, setRSearch] = useState("");
    const [rQuery, setRQuery] = useState("");
    const [rPage, setRPage] = useState(1);
    const [refRows, setRefRows] = useState([]);
    const [refTotal, setRefTotal] = useState(0);
    const [refLoading, setRefLoading] = useState(false);
    const rDebounce = useRef(null);
    const onRSearch = (v) => {
        setRSearch(v);
        clearTimeout(rDebounce.current);
        rDebounce.current = setTimeout(() => { setRPage(1); setRQuery(v.trim()); }, 350);
    };
    useEffect(() => {
        if (tab !== "referrers") return;
        setRefLoading(true);
        const qs = new URLSearchParams({ page: String(rPage), limit: String(PAGE) });
        if (rQuery) qs.set("search", rQuery);
        Services.getReferralReferrers("GET", null, token, qs.toString())
            .then((res) => {
                setRefLoading(false);
                if (res.Status === 1) { setRefRows(res.Referrers || []); setRefTotal(res.Total || 0); }
                else { toast.error(res.Message || "Could not load referrers"); handleAuth(res); }
            })
            .catch(() => { setRefLoading(false); toast.error("Could not load referrers"); });
        // eslint-disable-next-line
    }, [tab, rQuery, rPage]);

    const showPeopleOf = (r) => {
        setReferrer({ UserID: r.UserID, label: `${name(r.FirstName, r.LastName)} (${r.MyReferralCode})` });
        setState("all");
        setSearch("");
        setQuery("");
        setPage(1);
        setTab("people");
    };

    const t = (overview && overview.Totals) || {};
    const cfg = overview && overview.Config;

    return (
        <div className={dashboardclasses["dashboard-wrapper"]}>
            <div className={dashboardclasses["dashboard-leftside"]}>
                <SideNav isactive="referrals" />
            </div>
            <div className={dashboardclasses["dashboard-rightside"]}>
                <TopNav />
                <div className={dashboardclasses.CategoryWrapper}>
                    <div>
                        <h3 style={{ marginBottom: 4 }}>Referrals</h3>
                        <p style={{ color: "#64748b", margin: 0 }}>
                            Who invited whom with a referral code, the rewards paid, and the refer-and-earn rules.
                        </p>
                    </div>

                    {/* totals */}
                    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))", gap: 12 }}>
                        <Stat label="Joined with a code" value={overview ? t.JoinedWithCode : "…"} hint={overview ? `${t.JoinedThisMonth} this month` : ""} />
                        <Stat label="Rewarded" value={overview ? t.Rewarded : "…"} color="#15803d" hint="Reward paid to both" />
                        <Stat label="Waiting for first order" value={overview ? t.Waiting : "…"} color="#b45309" hint="Reward not paid yet" />
                        <Stat label="Code not found" value={overview ? t.UnknownCode : "…"} color="#64748b" hint="Typed a code nobody has" />
                        <Stat label="Customers who referred" value={overview ? t.ActiveReferrers : "…"} />
                        <Stat label="Paid to referrers" value={overview ? rupees(t.PaidToReferrers) : "…"} color="#1d4ed8" />
                        <Stat label="Paid to new customers" value={overview ? rupees(t.PaidToNewCustomers) : "…"} color="#1d4ed8" />
                    </div>

                    {/* current rules, in one line */}
                    {cfg && (
                        <div style={{ ...card, display: "flex", flexWrap: "wrap", alignItems: "center", gap: "8px 18px", background: cfg.IsEnabled ? "#f0fdf4" : "#fef2f2", borderColor: cfg.IsEnabled ? "#bbf7d0" : "#fecaca" }}>
                            <b style={{ color: cfg.IsEnabled ? "#15803d" : "#b91c1c" }}>{cfg.IsEnabled ? "Refer & earn is ON" : "Refer & earn is OFF"}</b>
                            <span>Referrer gets <b>{rupees(cfg.ReferrerReward)}</b></span>
                            <span>New customer gets <b>{rupees(cfg.ReferredReward)}</b></span>
                            <span>
                                Paid {cfg.TriggerEvent === "registration" ? <b>when they sign up</b> : <>after their <b>first order</b> of at least <b>{rupees(cfg.MinOrderValue)}</b></>}
                            </span>
                            <span>Max <b>{cfg.MaxReferralsPerUser}</b> rewarded referrals per customer</span>
                            <button type="button" className="btn btn-sm btn-outline-success" style={{ marginLeft: "auto" }} onClick={() => setTab("rules")}>Change rules</button>
                        </div>
                    )}

                    {/* tabs */}
                    <div style={{ display: "flex", gap: 8, flexWrap: "wrap", borderBottom: "1px solid #e2e8f0", paddingBottom: 10 }}>
                        {TABS.map(([k, label]) => (
                            <button key={k} type="button" style={chip(tab === k)} onClick={() => setTab(k)}>{label}</button>
                        ))}
                    </div>

                    {tab === "people" && (
                        <div style={card}>
                            <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center", marginBottom: 12 }}>
                                <input
                                    type="search"
                                    className="form-control"
                                    placeholder="Search name, mobile or code"
                                    value={search}
                                    onChange={(e) => onSearch(e.target.value)}
                                    style={{ flex: "1 1 240px", maxWidth: 360 }}
                                />
                                {STATES.map(([k, label]) => (
                                    <button key={k} type="button" style={chip(state === k)} onClick={() => { setState(k); setPage(1); }}>{label}</button>
                                ))}
                            </div>
                            {referrer && (
                                <div style={{ marginBottom: 10, display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                                    <span style={{ background: "#eff6ff", color: "#1d4ed8", borderRadius: 999, padding: "4px 12px", fontWeight: 600, fontSize: "0.84rem" }}>
                                        People referred by {referrer.label}
                                    </span>
                                    <button type="button" className="btn btn-sm btn-link" onClick={() => { setReferrer(null); setPage(1); }}>Show everyone</button>
                                </div>
                            )}
                            <div className="table-responsive">
                                <table style={{ width: "100%", borderCollapse: "collapse", minWidth: 860 }}>
                                    <thead>
                                        <tr>
                                            <th style={th}>New customer</th>
                                            <th style={th}>Joined</th>
                                            <th style={th}>Code used</th>
                                            <th style={th}>Referred by</th>
                                            <th style={th}>Status</th>
                                            <th style={th}>Reward to referrer</th>
                                            <th style={th}>Reward to new customer</th>
                                            <th style={th}>Orders</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {loading && (
                                            <tr><td style={td} colSpan={8}>Loading…</td></tr>
                                        )}
                                        {!loading && rows.length === 0 && (
                                            <tr><td style={{ ...td, color: "#64748b" }} colSpan={8}>No referrals match.</td></tr>
                                        )}
                                        {!loading && rows.map((r) => {
                                            const st = STATE_STYLE[r.State] || STATE_STYLE.unknown;
                                            return (
                                                <tr key={r.UserID}>
                                                    <td style={td}>
                                                        <button type="button" className="btn btn-link p-0" style={{ fontWeight: 600, textAlign: "left" }} onClick={() => navigate(`/customers/${r.UserID}`)}>
                                                            {name(r.FirstName, r.LastName)}
                                                        </button>
                                                        <div style={{ color: "#64748b", fontSize: "0.8rem" }}>{r.MobileNumber}</div>
                                                    </td>
                                                    <td style={td}>{day(r.JoinedAt)}</td>
                                                    <td style={td}><code>{r.CodeUsed}</code></td>
                                                    <td style={td}>
                                                        {r.ReferrerID ? (
                                                            <>
                                                                <button type="button" className="btn btn-link p-0" style={{ fontWeight: 600, textAlign: "left" }} onClick={() => navigate(`/customers/${r.ReferrerID}`)}>
                                                                    {name(r.ReferrerFirstName, r.ReferrerLastName)}
                                                                </button>
                                                                <div style={{ color: "#64748b", fontSize: "0.8rem" }}>{r.ReferrerMobile}</div>
                                                            </>
                                                        ) : <span style={{ color: "#94a3b8" }}>No customer has this code</span>}
                                                    </td>
                                                    <td style={td}>
                                                        <span style={{ background: st.bg, color: st.fg, borderRadius: 999, padding: "3px 10px", fontWeight: 700, fontSize: "0.75rem", whiteSpace: "nowrap" }}>{st.label}</span>
                                                        {r.State === "rewarded" && r.CreditedAt && <div style={{ color: "#64748b", fontSize: "0.78rem", marginTop: 4 }}>on {day(r.CreditedAt)}</div>}
                                                    </td>
                                                    <td style={td}>{r.State === "rewarded" ? <b style={{ color: "#15803d" }}>{rupees(r.ReferrerRewardAmount)}</b> : "—"}</td>
                                                    <td style={td}>{r.State === "rewarded" ? <b style={{ color: "#15803d" }}>{rupees(r.ReferredRewardAmount)}</b> : "—"}</td>
                                                    <td style={td}>
                                                        {r.CompletedOrders}
                                                        {r.RewardOrderID ? (
                                                            <div>
                                                                <button type="button" className="btn btn-link p-0" style={{ fontSize: "0.78rem" }} onClick={() => navigate(`/orders/${r.RewardOrderID}`)}>
                                                                    Reward order #{r.RewardOrderID}
                                                                </button>
                                                            </div>
                                                        ) : null}
                                                    </td>
                                                </tr>
                                            );
                                        })}
                                    </tbody>
                                </table>
                            </div>
                            <Pager page={page} total={total} onPage={setPage} />
                        </div>
                    )}

                    {tab === "referrers" && (
                        <div style={card}>
                            <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center", marginBottom: 12 }}>
                                <input
                                    type="search"
                                    className="form-control"
                                    placeholder="Search referrer name, mobile or code"
                                    value={rSearch}
                                    onChange={(e) => onRSearch(e.target.value)}
                                    style={{ flex: "1 1 240px", maxWidth: 360 }}
                                />
                                <span style={{ color: "#64748b", fontSize: "0.85rem" }}>Customers whose code others used, most first.</span>
                            </div>
                            <div className="table-responsive">
                                <table style={{ width: "100%", borderCollapse: "collapse", minWidth: 760 }}>
                                    <thead>
                                        <tr>
                                            <th style={th}>Referrer</th>
                                            <th style={th}>Their code</th>
                                            <th style={th}>People joined</th>
                                            <th style={th}>Rewarded</th>
                                            <th style={th}>Earned</th>
                                            <th style={th}>Last joined</th>
                                            <th style={th}></th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {refLoading && <tr><td style={td} colSpan={7}>Loading…</td></tr>}
                                        {!refLoading && refRows.length === 0 && (
                                            <tr><td style={{ ...td, color: "#64748b" }} colSpan={7}>Nobody has referred anyone yet.</td></tr>
                                        )}
                                        {!refLoading && refRows.map((r) => (
                                            <tr key={r.UserID}>
                                                <td style={td}>
                                                    <button type="button" className="btn btn-link p-0" style={{ fontWeight: 600, textAlign: "left" }} onClick={() => navigate(`/customers/${r.UserID}`)}>
                                                        {name(r.FirstName, r.LastName)}
                                                    </button>
                                                    <div style={{ color: "#64748b", fontSize: "0.8rem" }}>{r.MobileNumber}</div>
                                                </td>
                                                <td style={td}><code>{r.MyReferralCode}</code></td>
                                                <td style={{ ...td, fontWeight: 700 }}>{r.Joined}</td>
                                                <td style={td}>{r.Rewarded}</td>
                                                <td style={{ ...td, fontWeight: 700, color: r.Earned ? "#15803d" : "#0f172a" }}>{rupees(r.Earned)}</td>
                                                <td style={td}>{day(r.LastJoinedAt)}</td>
                                                <td style={td}>
                                                    <button type="button" className="btn btn-sm btn-outline-primary" onClick={() => showPeopleOf(r)}>See people</button>
                                                </td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                            <Pager page={rPage} total={refTotal} onPage={setRPage} />
                        </div>
                    )}

                    {tab === "rules" && (
                        <div style={card}>
                            <ReferralSettingsTab onSaved={loadOverview} />
                        </div>
                    )}
                </div>
            </div>
        </div>
    );
}

export default Referrals;
