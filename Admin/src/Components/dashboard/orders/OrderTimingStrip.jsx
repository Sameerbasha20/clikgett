import React, { useEffect, useState } from "react";

// Top of the admin order page: when the order was placed, when it was delivered, and, while
// it is on its way, a live countdown to the promised delivery time (turns red when late).
// All times are shown in India time.

const IST = "Asia/Kolkata";
const DELIVERED = 1;
const CANCELLED = [3, 4];
const RETURNED = 6;

const toDate = (v) => {
    if (!v) return null;
    const d = new Date(v);
    return isNaN(d) ? null : d;
};
const dayTime = (d) =>
    d.toLocaleString("en-IN", { timeZone: IST, day: "numeric", month: "short", hour: "numeric", minute: "2-digit", hour12: true });
const time = (d) => d.toLocaleTimeString("en-IN", { timeZone: IST, hour: "numeric", minute: "2-digit", hour12: true });

// 754 s → "12:34", 3754 s → "1:02:34", 2 days+ → "2 days 5 hr"
const clock = (totalSeconds) => {
    const s = Math.max(0, Math.floor(totalSeconds));
    // A day or more (an order left open): "2 days 5 hr" reads better than a 50-hour clock.
    if (s >= 86400) {
        const d = Math.floor(s / 86400);
        const h = Math.floor((s % 86400) / 3600);
        return `${d} day${d === 1 ? "" : "s"}${h ? ` ${h} hr` : ""}`;
    }
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const sec = String(s % 60).padStart(2, "0");
    return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${sec}` : `${m}:${sec}`;
};
// 54 min → "54 min", 95 min → "1 hr 35 min"
const duration = (ms) => {
    const min = Math.max(0, Math.round(ms / 60000));
    if (min < 60) return `${min} min`;
    const h = Math.floor(min / 60);
    const rest = min % 60;
    return rest ? `${h} hr ${rest} min` : `${h} hr`;
};

const box = { flex: "1 1 200px", background: "#fff", border: "1px solid #e2e8f0", borderRadius: 12, padding: "12px 16px", minWidth: 0 };
const label = { fontSize: "0.72rem", fontWeight: 700, color: "#64748b", textTransform: "uppercase", letterSpacing: "0.04em" };
const big = { fontSize: "1.35rem", fontWeight: 800, color: "#0f172a", lineHeight: 1.25, marginTop: 4 };
const small = { fontSize: "0.82rem", color: "#64748b", marginTop: 2 };

function OrderTimingStrip({ placedAt, finishedAt, eta, status }) {
    const placed = toDate(placedAt);
    const finished = toDate(finishedAt);
    const due = toDate(eta);
    const st = Number(status);
    const delivered = st === DELIVERED;
    const cancelled = CANCELLED.includes(st) || st === RETURNED;
    const live = !delivered && !cancelled;

    const [now, setNow] = useState(() => Date.now());
    useEffect(() => {
        if (!live) return undefined;
        const t = setInterval(() => setNow(Date.now()), 1000);
        return () => clearInterval(t);
    }, [live]);

    if (!placed) return null;
    const left = due ? (due.getTime() - now) / 1000 : null;
    const late = left !== null && left < 0;

    return (
        <div style={{ display: "flex", gap: 12, flexWrap: "wrap", margin: "4px 0 16px" }}>
            <div style={{ ...box, borderLeft: "5px solid #3b82f6" }}>
                <div style={label}>Order placed</div>
                <div style={big}>{time(placed)}</div>
                <div style={small}>{dayTime(placed)}</div>
            </div>

            {delivered && (
                <div style={{ ...box, borderLeft: "5px solid #16a34a", background: "#f0fdf4" }}>
                    <div style={label}>Order delivered</div>
                    <div style={{ ...big, color: "#15803d" }}>{finished ? time(finished) : "Delivered"}</div>
                    <div style={small}>
                        {finished ? `Took ${duration(finished - placed)}` : ""}
                        {finished && due ? (finished <= due ? " · on time" : ` · ${duration(finished - due)} late`) : ""}
                    </div>
                </div>
            )}

            {cancelled && (
                <div style={{ ...box, borderLeft: "5px solid #dc2626", background: "#fef2f2" }}>
                    <div style={label}>{st === RETURNED ? "Order returned" : "Order cancelled"}</div>
                    <div style={{ ...big, color: "#b91c1c" }}>{finished ? time(finished) : "Cancelled"}</div>
                    <div style={small}>{finished ? dayTime(finished) : ""}</div>
                </div>
            )}

            {live && (
                <div style={{ ...box, borderLeft: `5px solid ${late ? "#dc2626" : "#f59e0b"}`, background: late ? "#fef2f2" : "#fffbeb" }}>
                    <div style={label}>{late ? "Delivery is late by" : "Delivery due in"}</div>
                    <div style={{ ...big, fontSize: "1.8rem", fontVariantNumeric: "tabular-nums", color: late ? "#b91c1c" : "#b45309" }}>
                        {left === null ? "—" : clock(Math.abs(left))}
                    </div>
                    <div style={small}>{due ? `Promised by ${time(due)}` : "No delivery time set"}</div>
                </div>
            )}

            {live && (
                <div style={{ ...box, borderLeft: "5px solid #94a3b8" }}>
                    <div style={label}>Time since order</div>
                    <div style={{ ...big, fontVariantNumeric: "tabular-nums" }}>{clock((now - placed.getTime()) / 1000)}</div>
                    <div style={small}>Not delivered yet</div>
                </div>
            )}
        </div>
    );
}

export default OrderTimingStrip;
