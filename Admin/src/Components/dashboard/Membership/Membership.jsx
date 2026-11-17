import React, { useEffect, useState } from "react";
import { toast } from "react-toastify";
import TopNav from "../../Navbar/topNav";
import SideNav from "../../Navbar/sideNav";
import dashboardclasses from "../dashboard.module.css";
import classes from "../Dashboard/Dashboard.module.css";
import { Services } from "../../../Services";
import usePagedList from "../usePagedList";

const empty = {
    PlanID: null, PlanName: "", Price: "", DurationDays: 30, FreeDelivery: true, ExtraCashbackPercentage: 0, Status: 1,
    Description: "", BenefitsText: "", Color: "#16A34A", ImageUrl: "", SortOrder: 0, Archived: 0,
    MemberFreeDeliveryMinOrder: "", MaxCashbackPerOrder: "", FreeDeliveriesPerCycle: "",
};
const fmtDate = (v) => (v ? new Date(v).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }) : "—");
const blank = (v) => (v === null || v === undefined ? "" : String(Number(v)));
const toast2 = (res, ok) => (res && res.Status === 1
    ? toast.success(res.Message || ok, { position: "top-center", autoClose: 1800 })
    : toast.error((res && res.Message) || "Something went wrong", { position: "top-center" }));

/**
 * Membership plans customers buy in the app (paid online), and the members.
 * A plan gives free delivery (optionally above a minimum order and a number of times per period),
 * extra cashback (optionally capped per order), member prices per product and % off whole categories.
 */
function Membership() {
    const [plans, setPlans] = useState([]);
    const [members, setMembers] = useState([]);
    const [showAll, setShowAll] = useState(false);
    const [search, setSearch] = useState("");
    const pagedMembers = usePagedList(members);
    const [form, setForm] = useState(null);
    const [saving, setSaving] = useState(false);
    const [grant, setGrant] = useState(null);
    const [discountPlan, setDiscountPlan] = useState(null);
    const [discounts, setDiscounts] = useState([]);
    const [categories, setCategories] = useState([]);
    const [newDiscount, setNewDiscount] = useState({ CategoryID: "", DiscountPercent: "" });

    const loadMembers = async (all = showAll, q = search) => {
        const params = [all ? "all=1" : "", q.trim() ? `q=${encodeURIComponent(q.trim())}` : ""].filter(Boolean).join("&");
        const m = await Services.getMembers(undefined, params);
        if (m && m.Status === 1) setMembers(m.Members || []);
    };
    const load = async () => {
        const p = await Services.getMembershipPlans();
        if (p && p.Status === 1) setPlans(p.Plans || []);
        loadMembers();
    };

    useEffect(() => {
        load();
        Services.getCategories("GET", null).then((r) => setCategories((r && r.Categories) || [])).catch(() => {});
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    const save = async (e) => {
        e.preventDefault();
        setSaving(true);
        const res = await Services.saveMembershipPlan({
            ...form,
            Price: parseFloat(form.Price),
            DurationDays: parseInt(form.DurationDays, 10),
            ExtraCashbackPercentage: parseFloat(form.ExtraCashbackPercentage || 0),
            Benefits: String(form.BenefitsText || "").split("\n").map((x) => x.trim()).filter(Boolean),
            SortOrder: parseInt(form.SortOrder, 10) || 0,
        });
        setSaving(false);
        toast2(res, "Plan saved");
        if (res && res.Status === 1) {
            setForm(null);
            load();
        }
    };

    const editPlan = (p) => setForm({
        PlanID: p.PlanID, PlanName: p.PlanName, Price: Number(p.Price), DurationDays: p.DurationDays,
        FreeDelivery: Number(p.FreeDelivery) === 1, ExtraCashbackPercentage: Number(p.ExtraCashbackPercentage), Status: Number(p.Status) === 1 ? 1 : 0,
        Description: p.Description || "", BenefitsText: (p.Benefits || []).join("\n"), Color: p.Color || "#16A34A", ImageUrl: p.ImageUrl || "",
        SortOrder: p.SortOrder || 0, Archived: Number(p.Archived) === 1 ? 1 : 0,
        MemberFreeDeliveryMinOrder: blank(p.MemberFreeDeliveryMinOrder), MaxCashbackPerOrder: blank(p.MaxCashbackPerOrder),
        FreeDeliveriesPerCycle: p.FreeDeliveriesPerCycle == null ? "" : String(p.FreeDeliveriesPerCycle),
    });

    const removePlan = async (p) => {
        if (!window.confirm(`Delete "${p.PlanName}"? If customers have had it, it is archived instead.`)) return;
        const res = await Services.deleteMembershipPlan(p.PlanID);
        toast2(res, "Plan removed");
        load();
    };

    const openDiscounts = async (p) => {
        setDiscountPlan(p);
        setNewDiscount({ CategoryID: "", DiscountPercent: "" });
        const r = await Services.getMembershipCategoryDiscounts(p.PlanID);
        setDiscounts((r && r.Discounts) || []);
    };
    const addDiscount = async (e) => {
        e.preventDefault();
        const res = await Services.saveMembershipCategoryDiscount({ PlanID: discountPlan.PlanID, ...newDiscount });
        toast2(res, "Category discount saved");
        if (res && res.Status === 1) openDiscounts(discountPlan);
    };
    const removeDiscount = async (d) => {
        const res = await Services.deleteMembershipCategoryDiscount(d.ID);
        toast2(res, "Removed");
        openDiscounts(discountPlan);
    };

    const submitGrant = async (e) => {
        e.preventDefault();
        const res = await Services.grantMembership({ ...grant, Days: grant.Days ? parseInt(grant.Days, 10) : undefined });
        toast2(res, "Membership given");
        if (res && res.Status === 1) {
            setGrant(null);
            load();
        }
    };
    const extend = async (m) => {
        const days = window.prompt(`Add how many days to ${m.CustomerName || m.MobileNumber}'s ${m.PlanName}?`, "30");
        if (!days) return;
        const res = await Services.extendMembership({ UserMembershipID: m.UserMembershipID, Days: parseInt(days, 10) });
        toast2(res, "Extended");
        loadMembers();
    };
    const cancel = async (m) => {
        const note = window.prompt(`Cancel ${m.CustomerName || m.MobileNumber}'s ${m.PlanName} now? Reason (no refund is made here):`, "");
        if (note === null) return;
        const res = await Services.cancelMembership({ UserMembershipID: m.UserMembershipID, Note: note || "Cancelled by admin" });
        toast2(res, "Cancelled");
        load();
    };

    const field = (key, value) => setForm((f) => ({ ...f, [key]: value }));
    const benefitsSummary = (p) => [
        Number(p.FreeDelivery) === 1
            ? `Free delivery${Number(p.MemberFreeDeliveryMinOrder) > 0 ? ` above ₹${Number(p.MemberFreeDeliveryMinOrder)}` : ""}${p.FreeDeliveriesPerCycle ? ` (${p.FreeDeliveriesPerCycle}× per period)` : ""}`
            : null,
        Number(p.ExtraCashbackPercentage) > 0
            ? `+${Number(p.ExtraCashbackPercentage)}% cashback${Number(p.MaxCashbackPerOrder) > 0 ? ` (max ₹${Number(p.MaxCashbackPerOrder)}/order)` : ""}`
            : null,
    ].filter(Boolean).join(" · ") || "—";
    const activePlans = plans.filter((p) => Number(p.Archived) !== 1);

    return (
        <div className={dashboardclasses["dashboard-wrapper"]}>
            <div className={dashboardclasses["dashboard-leftside"]}>
                <SideNav isactive="membership" />
            </div>
            <div className={dashboardclasses["dashboard-rightside"]}>
                <TopNav />
                <div className={classes.page}>
                    <div className={classes.pageHead}>
                        <div>
                            <h2>Membership</h2>
                            <span className={classes.muted}>Customers buy these in the app (Profile → Membership). Buying again while active adds the days.</span>
                        </div>
                        <div style={{ display: "flex", gap: 8 }}>
                            <button type="button" className={classes.refresh} onClick={() => setGrant({ PlanID: activePlans[0] ? activePlans[0].PlanID : "", MobileNumber: "", Days: "", Note: "" })}>Give membership</button>
                            <button type="button" className={classes.refresh} onClick={() => setForm({ ...empty })}>+ New plan</button>
                        </div>
                    </div>

                    {form && (
                        <form className={classes.card} onSubmit={save}>
                            <div className={classes.cardHead}><h3>{form.PlanID ? "Edit plan" : "New plan"}</h3></div>
                            <h4 style={{ fontSize: "0.95rem", margin: "4px 0 8px" }}>Basics</h4>
                            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: 12 }}>
                                <label>Plan name
                                    <input className="form-control" value={form.PlanName} onChange={(e) => field("PlanName", e.target.value)} required />
                                </label>
                                <label>Price (₹)
                                    <input className="form-control" type="number" min="1" step="1" value={form.Price} onChange={(e) => field("Price", e.target.value)} required />
                                </label>
                                <label>Duration (days)
                                    <input className="form-control" type="number" min="1" value={form.DurationDays} onChange={(e) => field("DurationDays", e.target.value)} required />
                                </label>
                                <label>Display order
                                    <input className="form-control" type="number" value={form.SortOrder} onChange={(e) => field("SortOrder", e.target.value)} />
                                </label>
                            </div>

                            <h4 style={{ fontSize: "0.95rem", margin: "16px 0 8px" }}>Benefits and limits</h4>
                            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: 12 }}>
                                <label style={{ alignSelf: "end" }}><input type="checkbox" checked={!!form.FreeDelivery} onChange={(e) => field("FreeDelivery", e.target.checked)} /> Free delivery (long-distance fee still applies)</label>
                                <label>Free delivery only above (₹)
                                    <input className="form-control" type="number" min="0" placeholder="Any order" disabled={!form.FreeDelivery} value={form.MemberFreeDeliveryMinOrder} onChange={(e) => field("MemberFreeDeliveryMinOrder", e.target.value)} />
                                </label>
                                <label>Free deliveries per plan period
                                    <input className="form-control" type="number" min="1" step="1" placeholder="Unlimited" disabled={!form.FreeDelivery} value={form.FreeDeliveriesPerCycle} onChange={(e) => field("FreeDeliveriesPerCycle", e.target.value)} />
                                </label>
                                <label>Extra cashback (%)
                                    <input className="form-control" type="number" min="0" max="50" step="0.5" value={form.ExtraCashbackPercentage} onChange={(e) => field("ExtraCashbackPercentage", e.target.value)} />
                                </label>
                                <label>Max extra cashback per order (₹)
                                    <input className="form-control" type="number" min="0" placeholder="No cap" value={form.MaxCashbackPerOrder} onChange={(e) => field("MaxCashbackPerOrder", e.target.value)} />
                                </label>
                            </div>
                            <span className={classes.muted} style={{ display: "block", marginTop: 6 }}>
                                Member prices: per product in Products → Membership Pricing, or % off whole categories with "Category discounts" in the plan list.
                            </span>

                            <h4 style={{ fontSize: "0.95rem", margin: "16px 0 8px" }}>How it looks in the app</h4>
                            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: 12 }}>
                                <label>Short description
                                    <input className="form-control" maxLength={500} value={form.Description} onChange={(e) => field("Description", e.target.value)} placeholder="e.g. Free delivery and extra cashback all month" />
                                </label>
                                <label>Benefit list (one per line, up to 10)
                                    <textarea className="form-control" rows={3} value={form.BenefitsText} onChange={(e) => field("BenefitsText", e.target.value)} placeholder={"Free delivery above ₹199\n5% extra cashback"} />
                                </label>
                                <label>Colour
                                    <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                                        <input type="color" value={form.Color || "#16A34A"} onChange={(e) => field("Color", e.target.value.toUpperCase())} style={{ width: 44, height: 36, border: "none", background: "none" }} />
                                        <input className="form-control" value={form.Color} onChange={(e) => field("Color", e.target.value)} />
                                    </div>
                                </label>
                                <label>Image URL (optional)
                                    <input className="form-control" value={form.ImageUrl} onChange={(e) => field("ImageUrl", e.target.value)} placeholder="https://…" />
                                </label>
                            </div>
                            <span className={classes.muted} style={{ display: "block", marginTop: 6 }}>The description, benefit list, colour and image show in the next app update.</span>

                            <div style={{ display: "flex", gap: 24, margin: "14px 0" }}>
                                <label><input type="checkbox" checked={form.Status === 1} disabled={form.Archived === 1} onChange={(e) => field("Status", e.target.checked ? 1 : 0)} /> Available to buy</label>
                                {form.PlanID && <label><input type="checkbox" checked={form.Archived === 1} onChange={(e) => field("Archived", e.target.checked ? 1 : 0)} /> Archived (hidden everywhere; members keep it until it ends)</label>}
                            </div>
                            <div style={{ display: "flex", gap: 8 }}>
                                <button type="submit" className="btn btn-success" disabled={saving}>{saving ? "Saving…" : "Save plan"}</button>
                                <button type="button" className="btn btn-outline-secondary" onClick={() => setForm(null)}>Cancel</button>
                            </div>
                        </form>
                    )}

                    {grant && (
                        <form className={classes.card} onSubmit={submitGrant}>
                            <div className={classes.cardHead}><h3>Give a membership (free)</h3></div>
                            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: 12 }}>
                                <label>Customer mobile
                                    <input className="form-control" value={grant.MobileNumber} onChange={(e) => setGrant({ ...grant, MobileNumber: e.target.value })} placeholder="10-digit number" required />
                                </label>
                                <label>Plan
                                    <select className="form-select" value={grant.PlanID} onChange={(e) => setGrant({ ...grant, PlanID: e.target.value })} required>
                                        {activePlans.map((p) => <option key={p.PlanID} value={p.PlanID}>{p.PlanName}</option>)}
                                    </select>
                                </label>
                                <label>Days (empty = plan length)
                                    <input className="form-control" type="number" min="1" value={grant.Days} onChange={(e) => setGrant({ ...grant, Days: e.target.value })} />
                                </label>
                                <label>Note
                                    <input className="form-control" value={grant.Note} onChange={(e) => setGrant({ ...grant, Note: e.target.value })} placeholder="e.g. Sorry for the late order" />
                                </label>
                            </div>
                            <span className={classes.muted} style={{ display: "block", margin: "6px 0 10px" }}>If the customer already has a plan, this one starts when it ends.</span>
                            <div style={{ display: "flex", gap: 8 }}>
                                <button type="submit" className="btn btn-success">Give membership</button>
                                <button type="button" className="btn btn-outline-secondary" onClick={() => setGrant(null)}>Cancel</button>
                            </div>
                        </form>
                    )}

                    {discountPlan && (
                        <div className={classes.card}>
                            <div className={classes.cardHead}>
                                <h3>Category discounts · {discountPlan.PlanName}</h3>
                                <button type="button" className={classes.linkBtn} onClick={() => setDiscountPlan(null)}>Close</button>
                            </div>
                            <span className={classes.muted}>Members of this plan get this % off every product in the category. If a product also has its own member price, the lower price applies. Products marked "No membership" are left out.</span>
                            <form onSubmit={addDiscount} style={{ display: "flex", gap: 8, margin: "10px 0", flexWrap: "wrap" }}>
                                <select className="form-select" style={{ maxWidth: 260 }} value={newDiscount.CategoryID} onChange={(e) => setNewDiscount({ ...newDiscount, CategoryID: e.target.value })} required>
                                    <option value="">Choose a category</option>
                                    {categories.map((c) => <option key={c.CategoryID} value={c.CategoryID}>{c.CategoryName}</option>)}
                                </select>
                                <input className="form-control" style={{ maxWidth: 140 }} type="number" min="0.5" max="90" step="0.5" placeholder="% off" value={newDiscount.DiscountPercent} onChange={(e) => setNewDiscount({ ...newDiscount, DiscountPercent: e.target.value })} required />
                                <button type="submit" className="btn btn-success">Save</button>
                            </form>
                            {discounts.length === 0 ? <span className={classes.muted}>No category discounts yet.</span> : (
                                <table className={classes.table}>
                                    <thead><tr><th>Category</th><th className={classes.num}>Discount</th><th className={classes.actions}>Actions</th></tr></thead>
                                    <tbody>
                                        {discounts.map((d) => (
                                            <tr key={d.ID}>
                                                <td>{d.CategoryName || `Category ${d.CategoryID}`}</td>
                                                <td className={classes.num}>{Number(d.DiscountPercent)}%</td>
                                                <td className={classes.actions}><button type="button" className={classes.linkBtn} onClick={() => removeDiscount(d)}>Remove</button></td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            )}
                        </div>
                    )}

                    <div className={classes.card}>
                        <div className={classes.cardHead}><h3>Plans</h3></div>
                        {plans.length === 0 ? (
                            <span className={classes.muted}>No plans yet.</span>
                        ) : (
                            <table className={classes.table}>
                                <thead>
                                    <tr><th>Plan</th><th className={classes.num}>Price</th><th className={classes.num}>Days</th><th>Benefits</th><th className={classes.num}>Active members</th><th>Status</th><th className={classes.actions}>Actions</th></tr>
                                </thead>
                                <tbody>
                                    {plans.map((p) => (
                                        <tr key={p.PlanID} style={Number(p.Archived) === 1 ? { opacity: 0.55 } : undefined}>
                                            <td>
                                                <span style={{ display: "inline-block", width: 10, height: 10, borderRadius: 3, background: p.Color || "#CBD5E1", marginRight: 6 }} />
                                                <b>{p.PlanName}</b>
                                                {p.Description && <div className={classes.muted} style={{ fontSize: "0.78rem" }}>{p.Description}</div>}
                                            </td>
                                            <td className={classes.num}>₹{Number(p.Price)}</td>
                                            <td className={classes.num}>{p.DurationDays}</td>
                                            <td>{benefitsSummary(p)}</td>
                                            <td className={classes.num}>{Number(p.ActiveMembers) || 0}</td>
                                            <td>{Number(p.Archived) === 1 ? "Archived" : Number(p.Status) === 1 ? "On sale" : "Hidden"}</td>
                                            <td className={classes.actions}>
                                                <div style={{ display: "flex", gap: 14, justifyContent: "flex-end", flexWrap: "wrap" }}>
                                                    <button type="button" className={classes.linkBtn} onClick={() => editPlan(p)}>Edit</button>
                                                    <button type="button" className={classes.linkBtn} onClick={() => openDiscounts(p)}>Category discounts</button>
                                                    {Number(p.Archived) !== 1 && <button type="button" className={classes.linkBtn} style={{ color: "#b91c1c" }} onClick={() => removePlan(p)}>Delete</button>}
                                                </div>
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        )}
                    </div>

                    <div className={classes.card}>
                        <div className={classes.cardHead}>
                            <h3>{showAll ? "All memberships" : "Active members"} <span className={classes.count}>{members.length}</span></h3>
                            <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                                <input className="form-control" style={{ maxWidth: 220 }} placeholder="Search name or mobile" value={search}
                                    onChange={(e) => setSearch(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") loadMembers(showAll, search); }} />
                                <label style={{ whiteSpace: "nowrap" }}><input type="checkbox" checked={showAll} onChange={(e) => { setShowAll(e.target.checked); loadMembers(e.target.checked, search); }} /> Show ended</label>
                            </div>
                        </div>
                        {members.length === 0 ? (
                            <span className={classes.muted}>No memberships found.</span>
                        ) : (
                            <>
                            <table className={classes.table}>
                                <thead><tr><th>Customer</th><th>Mobile</th><th>Plan</th><th className={classes.num}>Paid</th><th>Since</th><th>Until</th><th>State</th><th className={classes.actions}>Actions</th></tr></thead>
                                <tbody>
                                    {pagedMembers.rows.map((m) => (
                                        <tr key={m.UserMembershipID}>
                                            <td>{m.CustomerName || `User ${m.UserID}`}{m.AdminNote && <div className={classes.muted} style={{ fontSize: "0.75rem" }}>{m.AdminNote}</div>}</td>
                                            <td>{m.MobileNumber || "—"}</td>
                                            <td>{m.PlanName}{m.Source === "admin" && <span className={classes.muted}> · given</span>}</td>
                                            <td className={classes.num}>₹{Number(m.Price)}</td>
                                            <td>{fmtDate(m.StartDate)}</td>
                                            <td>{fmtDate(m.EndDate)}</td>
                                            <td>{m.State || "Active"}</td>
                                            <td className={classes.actions}>
                                                {(m.State === "Active" || m.State === "Upcoming") && (
                                                    <div style={{ display: "flex", gap: 14, justifyContent: "flex-end" }}>
                                                        <button type="button" className={classes.linkBtn} onClick={() => extend(m)}>Extend</button>
                                                        <button type="button" className={classes.linkBtn} style={{ color: "#b91c1c" }} onClick={() => cancel(m)}>Cancel</button>
                                                    </div>
                                                )}
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                            {pagedMembers.pager}
                            </>
                        )}
                    </div>
                </div>
            </div>
        </div>
    );
}

export default Membership;
