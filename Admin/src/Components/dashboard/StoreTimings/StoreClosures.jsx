import React, { useEffect, useState } from "react";
import { toast } from "react-toastify";
import { Services } from "../../../Services";

// Store Timings page: close the store for a while (hours / days / until a time), and plan
// closures ahead (a holiday, several days off). Everything reopens by itself on time.
// Times are India time.

const toastOpts = { position: "top-center", autoClose: 1800, hideProgressBar: true };
const IST = "Asia/Kolkata";
const QUICK = [
    { label: "1 hour", minutes: 60 },
    { label: "2 hours", minutes: 120 },
    { label: "5 hours", minutes: 300 },
    { label: "1 day", minutes: 1440 },
    { label: "2 days", minutes: 2880 },
];

const show = (v) =>
    new Date(v).toLocaleString("en-IN", { timeZone: IST, weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit", hour12: true });
// "YYYY-MM-DDTHH:mm" in India time, for <input type="datetime-local">
const istInputValue = (d) => new Date(d.getTime() + 330 * 60000).toISOString().slice(0, 16);
const istToday = () => istInputValue(new Date()).slice(0, 10);
const addDays = (ymd, n) => {
    const d = new Date(`${ymd}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() + n);
    return d.toISOString().slice(0, 10);
};
// India midnight tonight, as "YYYY-MM-DDTHH:mm"
const endOfTodayIst = () => `${addDays(istToday(), 1)}T00:00`;

const box = { border: "1px solid #e5e7eb", borderRadius: 12, padding: "1rem 1.2rem", background: "#fff", marginBottom: "1.2rem" };
const chip = { border: "1px solid #fca5a5", background: "#fff", color: "#b91c1c", borderRadius: 999, padding: "6px 14px", fontWeight: 600, cursor: "pointer" };
const muted = { color: "#64748b", fontSize: "0.85rem", margin: 0 };

function StoreClosures({ onChange }) {
    const token = { Authorization: `token ${sessionStorage.getItem("token")}` };
    const [busy, setBusy] = useState(false);
    const [until, setUntil] = useState("");
    const [closures, setClosures] = useState([]);
    // planned closure form
    const [kind, setKind] = useState("days"); // days | times
    const [fromDay, setFromDay] = useState(istToday());
    const [toDay, setToDay] = useState(istToday());
    const [fromTime, setFromTime] = useState("");
    const [toTime, setToTime] = useState("");
    const [reason, setReason] = useState("");

    const load = () => {
        Services.getStoreClosures("GET", null, token)
            .then((res) => res.Status === 1 && setClosures(res.Closures || []))
            .catch(() => {});
    };
    useEffect(() => {
        load();
        // eslint-disable-next-line
    }, []);

    const done = (res, fallback) => {
        setBusy(false);
        if (res && res.Status === 1) {
            toast.success(res.Message, toastOpts);
            if (onChange) onChange();
            load();
            return true;
        }
        toast.error((res && res.Message) || fallback, toastOpts);
        return false;
    };

    const closeFor = (body, confirmText) => {
        if (busy) return;
        if (!window.confirm(`${confirmText}\n\nCustomers cannot order until then. The store reopens by itself.`)) return;
        setBusy(true);
        Services.setStoreMode("PUT", JSON.stringify({ Mode: "CLOSED", ...body }), token)
            .then((res) => done(res, "Could not close the store"))
            .catch(() => done(null, "Could not close the store"));
    };

    const addClosure = (e) => {
        e.preventDefault();
        let StartAt;
        let EndAt;
        if (kind === "days") {
            if (!fromDay || !toDay) return toast.error("Choose the days", toastOpts);
            if (toDay < fromDay) return toast.error("The last day cannot be before the first day", toastOpts);
            StartAt = `${fromDay}T00:00`;
            EndAt = `${addDays(toDay, 1)}T00:00`; // closed for the whole of the last day
        } else {
            if (!fromTime || !toTime) return toast.error("Choose when it starts and ends", toastOpts);
            if (toTime <= fromTime) return toast.error("It must end after it starts", toastOpts);
            StartAt = fromTime;
            EndAt = toTime;
        }
        setBusy(true);
        Services.addStoreClosure("POST", JSON.stringify({ StartAt, EndAt, Reason: reason }), token)
            .then((res) => { if (done(res, "Could not save the closure")) setReason(""); })
            .catch(() => done(null, "Could not save the closure"));
    };

    const remove = (c) => {
        if (!window.confirm(`Remove the closure ${show(c.StartAt)} → ${show(c.EndAt)}?`)) return;
        setBusy(true);
        Services.deleteStoreClosure("DELETE", null, token, c.ClosureID)
            .then((res) => done(res, "Could not remove the closure"))
            .catch(() => done(null, "Could not remove the closure"));
    };

    const days = kind === "days" && fromDay && toDay && toDay >= fromDay
        ? Math.round((new Date(`${toDay}T00:00:00Z`) - new Date(`${fromDay}T00:00:00Z`)) / 86400000) + 1 : 0;

    return (
        <>
            <div style={box}>
                <h5 style={{ margin: "0 0 4px", fontWeight: 700 }}>Close the store for a while</h5>
                <p style={muted}>Closes now and reopens by itself (back to the store timings).</p>
                <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 12 }}>
                    {QUICK.map((q) => (
                        <button key={q.minutes} type="button" style={chip} disabled={busy}
                            onClick={() => closeFor({ Minutes: q.minutes }, `Close the store for ${q.label}?`)}>
                            {q.label}
                        </button>
                    ))}
                    <button type="button" style={chip} disabled={busy}
                        onClick={() => closeFor({ Until: endOfTodayIst() }, "Close the store for the rest of today?")}>
                        Rest of today
                    </button>
                </div>
                <div style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center", marginTop: 12 }}>
                    <span style={{ fontWeight: 600 }}>Or until</span>
                    <input type="datetime-local" className="form-control" style={{ width: 240, maxWidth: "100%" }}
                        value={until} min={istInputValue(new Date())} onChange={(e) => setUntil(e.target.value)} />
                    <button type="button" className="btn btn-danger btn-sm" disabled={busy || !until}
                        onClick={() => closeFor({ Until: until }, `Close the store until ${show(new Date(`${until}:00+05:30`))}?`)}>
                        Close until then
                    </button>
                </div>
            </div>

            <div style={box}>
                <h5 style={{ margin: "0 0 4px", fontWeight: 700 }}>Planned closures</h5>
                <p style={muted}>Close ahead of time: a holiday, several days off, or a few hours. The store closes and reopens by itself; scheduled-delivery slots in that time are hidden.</p>

                <form onSubmit={addClosure} style={{ display: "grid", gap: 10, marginTop: 12 }}>
                    <div style={{ display: "flex", gap: 16, flexWrap: "wrap" }}>
                        <label style={{ display: "flex", gap: 6, alignItems: "center", margin: 0 }}>
                            <input type="radio" checked={kind === "days"} onChange={() => setKind("days")} /> Whole days
                        </label>
                        <label style={{ display: "flex", gap: 6, alignItems: "center", margin: 0 }}>
                            <input type="radio" checked={kind === "times"} onChange={() => setKind("times")} /> Exact times
                        </label>
                    </div>
                    {kind === "days" ? (
                        <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "flex-end" }}>
                            <div><label className="form-label mb-1">First day</label>
                                <input type="date" className="form-control" value={fromDay} min={istToday()} onChange={(e) => { setFromDay(e.target.value); if (toDay < e.target.value) setToDay(e.target.value); }} /></div>
                            <div><label className="form-label mb-1">Last day</label>
                                <input type="date" className="form-control" value={toDay} min={fromDay || istToday()} onChange={(e) => setToDay(e.target.value)} /></div>
                            {days > 0 && <span style={{ ...muted, paddingBottom: 8 }}>Closed {days === 1 ? "all day" : `${days} full days`}</span>}
                        </div>
                    ) : (
                        <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
                            <div><label className="form-label mb-1">From</label>
                                <input type="datetime-local" className="form-control" value={fromTime} onChange={(e) => setFromTime(e.target.value)} /></div>
                            <div><label className="form-label mb-1">Until</label>
                                <input type="datetime-local" className="form-control" value={toTime} min={fromTime || undefined} onChange={(e) => setToTime(e.target.value)} /></div>
                        </div>
                    )}
                    <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "flex-end" }}>
                        <div style={{ flex: "1 1 260px" }}><label className="form-label mb-1">Reason (customers see it)</label>
                            <input type="text" className="form-control" maxLength={120} placeholder="e.g. Closed for Diwali" value={reason} onChange={(e) => setReason(e.target.value)} /></div>
                        <button type="submit" className="btn btn-success" disabled={busy}>Add closure</button>
                    </div>
                </form>

                <div style={{ marginTop: 14 }}>
                    {closures.length === 0 ? (
                        <p style={muted}>No closures planned.</p>
                    ) : (
                        <div className="table-responsive">
                            <table className="table table-sm" style={{ marginBottom: 0 }}>
                                <thead><tr><th>From</th><th>Until</th><th>Reason</th><th></th></tr></thead>
                                <tbody>
                                    {closures.map((c) => (
                                        <tr key={c.ClosureID} style={c.Now ? { background: "#fef2f2" } : undefined}>
                                            <td>{show(c.StartAt)} {c.Now && <span className="badge bg-danger ms-1">Closed now</span>}</td>
                                            <td>{show(c.EndAt)}</td>
                                            <td>{c.Reason || <span style={{ color: "#94a3b8" }}>—</span>}</td>
                                            <td><button type="button" className="btn btn-sm btn-outline-danger" disabled={busy} onClick={() => remove(c)}>{c.Now ? "Reopen now" : "Remove"}</button></td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    )}
                </div>
            </div>
        </>
    );
}

export default StoreClosures;
