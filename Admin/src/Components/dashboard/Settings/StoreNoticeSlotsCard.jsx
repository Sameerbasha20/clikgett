import React, { useEffect, useState } from "react";
import { toast } from "react-toastify";
import { Services } from "../../../Services";

// Settings > Operational: the customer notice (high demand, heavy rain, ...) and the
// scheduled-delivery slots. Saved separately from the rest of the page.
const NOTICE_TYPES = [
    { value: "high_demand", label: "High demand", sample: "High demand right now - deliveries may take a little longer" },
    { value: "rain", label: "Heavy rain", sample: "Heavy rain in Kurnool - deliveries may take longer" },
    { value: "info", label: "Information", sample: "" },
    { value: "other", label: "Other", sample: "" },
];

const hourOptions = Array.from({ length: 25 }, (_, h) => h);
const hourLabel = (h) => (h === 0 || h === 24 ? "12 AM" : h === 12 ? "12 PM" : h < 12 ? `${h} AM` : `${h - 12} PM`);

// "YYYY-MM-DDTHH:mm" in the browser's local time for <input type="datetime-local">
const toLocalInput = (value) => {
    if (!value) return "";
    const d = new Date(value);
    if (isNaN(d)) return "";
    const pad = (n) => String(n).padStart(2, "0");
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

function StoreNoticeSlotsCard() {
    const token = { Authorization: `token ${sessionStorage.getItem("token")}` };
    const [settingId, setSettingId] = useState(1);
    const [saving, setSaving] = useState(false);
    const [preview, setPreview] = useState(null);

    const [noticeOn, setNoticeOn] = useState(false);
    const [noticeType, setNoticeType] = useState("high_demand");
    const [noticeText, setNoticeText] = useState("");
    const [noticeUntil, setNoticeUntil] = useState("");
    const [extraMinutes, setExtraMinutes] = useState("0");

    const [slotsOn, setSlotsOn] = useState(true);
    const [startHour, setStartHour] = useState(8);
    const [endHour, setEndHour] = useState(22);
    const [interval, setIntervalMinutes] = useState("120");
    const [leadMinutes, setLeadMinutes] = useState("60");
    const [maxDays, setMaxDays] = useState("30");
    const [maxOrders, setMaxOrders] = useState("");

    const loadPreview = () => {
        Services.getDeliverySlots(token).then((res) => setPreview(res && res.Status === 1 ? res : null)).catch(() => setPreview(null));
    };

    const load = () => {
        Services.getShopStatus("GET", null, token)
            .then((res) => {
                if (res.status !== 1 || !res.Shop) return;
                const s = res.Shop;
                setSettingId(s.SettingID || 1);
                setNoticeOn(Number(s.StoreNoticeEnabled) === 1);
                setNoticeType(s.StoreNoticeType || "high_demand");
                setNoticeText(s.StoreNoticeText || "");
                setNoticeUntil(toLocalInput(s.StoreNoticeUntil));
                setExtraMinutes(String(s.NoticeExtraETAMinutes != null ? s.NoticeExtraETAMinutes : 0));
                setSlotsOn(s.SlotsEnabled == null ? true : Number(s.SlotsEnabled) === 1);
                setStartHour(s.SlotStartHour != null ? Number(s.SlotStartHour) : 8);
                setEndHour(s.SlotEndHour != null ? Number(s.SlotEndHour) : 22);
                setIntervalMinutes(String(s.SlotIntervalMinutes != null ? s.SlotIntervalMinutes : 120));
                setLeadMinutes(String(s.SlotLeadMinutes != null ? s.SlotLeadMinutes : 60));
                setMaxDays(String(s.SlotMaxDays != null ? s.SlotMaxDays : 30));
                setMaxOrders(s.SlotMaxOrders != null ? String(s.SlotMaxOrders) : "");
            })
            .catch((err) => console.error(err));
        loadPreview();
    };

    useEffect(() => {
        load();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    const pickType = (value) => {
        setNoticeType(value);
        const t = NOTICE_TYPES.find((x) => x.value === value);
        if (t && t.sample && !noticeText.trim()) setNoticeText(t.sample);
    };

    const save = (e) => {
        e.preventDefault();
        if (noticeOn && !noticeText.trim()) {
            toast.error("Write the notice text before turning it on");
            return;
        }
        if (Number(endHour) <= Number(startHour)) {
            toast.error("The last slot must end after the first slot starts");
            return;
        }
        setSaving(true);
        const payload = {
            StoreNoticeEnabled: noticeOn ? 1 : 0,
            StoreNoticeType: noticeType,
            StoreNoticeText: noticeText.trim(),
            StoreNoticeUntil: noticeUntil ? new Date(noticeUntil).toISOString() : "",
            NoticeExtraETAMinutes: Math.max(0, parseInt(extraMinutes, 10) || 0),
            SlotsEnabled: slotsOn ? 1 : 0,
            SlotStartHour: Number(startHour),
            SlotEndHour: Number(endHour),
            SlotIntervalMinutes: parseInt(interval, 10) || 120,
            SlotLeadMinutes: Math.max(0, parseInt(leadMinutes, 10) || 0),
            SlotMaxDays: Math.max(0, parseInt(maxDays, 10) || 0),
            SlotMaxOrders: maxOrders === "" ? "" : Math.max(1, parseInt(maxOrders, 10) || 1),
        };
        Services.updateStoreData("PUT", JSON.stringify(payload), token, settingId)
            .then((res) => {
                setSaving(false);
                if (res && res.status === 1) {
                    toast.success("Notice and delivery slots saved");
                    load();
                } else {
                    toast.error((res && res.Message) || "Could not save");
                }
            })
            .catch((err) => {
                setSaving(false);
                console.error(err);
                toast.error("Could not save the notice and slots");
            });
    };

    const tomorrow = preview && preview.Days ? preview.Days.find((d) => d.DayLabel === "Tomorrow") || preview.Days[0] : null;

    return (
        <form onSubmit={save} className="card p-4 shadow-sm mb-4" style={{ maxWidth: "900px" }}>
            <h4 style={{ borderBottom: "2px solid #e2e8f0", paddingBottom: "10px", marginBottom: "20px" }}>
                Customer Notice & Delivery Slots
            </h4>

            {/* Notice */}
            <div className="card p-3 mb-4" style={{ background: noticeOn ? "#fffbeb" : "#f8fafc", borderColor: noticeOn ? "#fcd34d" : undefined }}>
                <div className="d-flex align-items-center justify-content-between mb-2">
                    <h5 style={{ color: "#1e40af", margin: 0 }}>Notice on the app's home screen</h5>
                    <div className="form-check form-switch m-0">
                        <input className="form-check-input" type="checkbox" id="noticeOn" checked={noticeOn} onChange={(e) => setNoticeOn(e.target.checked)} />
                        <label className="form-check-label fw-bold" htmlFor="noticeOn">{noticeOn ? "Showing" : "Off"}</label>
                    </div>
                </div>
                <p style={{ color: "#64748b", fontSize: "0.85rem", marginBottom: "12px" }}>
                    Tell customers about high demand, heavy rain or anything else. Optional extra minutes are added to every delivery time while the notice is on.
                    The banner shows in the next app update; the extra minutes apply straight away.
                </p>
                <div className="row g-3">
                    <div className="col-md-4">
                        <label className="form-label fw-bold">Type</label>
                        <select className="form-select" value={noticeType} onChange={(e) => pickType(e.target.value)}>
                            {NOTICE_TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
                        </select>
                    </div>
                    <div className="col-md-8">
                        <label className="form-label fw-bold">Message (max 300 characters)</label>
                        <input className="form-control" maxLength={300} value={noticeText} onChange={(e) => setNoticeText(e.target.value)}
                            placeholder="e.g. Heavy rain in Kurnool - deliveries may take longer" />
                    </div>
                    <div className="col-md-4">
                        <label className="form-label fw-bold">Extra delivery minutes</label>
                        <input type="number" min="0" max="120" className="form-control" value={extraMinutes} onChange={(e) => setExtraMinutes(e.target.value)} />
                    </div>
                    <div className="col-md-5">
                        <label className="form-label fw-bold">Turn off automatically at (optional)</label>
                        <input type="datetime-local" className="form-control" value={noticeUntil} onChange={(e) => setNoticeUntil(e.target.value)} />
                    </div>
                    <div className="col-md-3 d-flex align-items-end">
                        {noticeUntil && <button type="button" className="btn btn-outline-secondary w-100" onClick={() => setNoticeUntil("")}>No end time</button>}
                    </div>
                </div>
            </div>

            {/* Slots */}
            <div className="card p-3 mb-4" style={{ background: "#f8fafc" }}>
                <div className="d-flex align-items-center justify-content-between mb-2">
                    <h5 style={{ color: "#1e40af", margin: 0 }}>Scheduled delivery slots</h5>
                    <div className="form-check form-switch m-0">
                        <input className="form-check-input" type="checkbox" id="slotsOn" checked={slotsOn} onChange={(e) => setSlotsOn(e.target.checked)} />
                        <label className="form-check-label fw-bold" htmlFor="slotsOn">{slotsOn ? "Customers can schedule" : "Scheduling off"}</label>
                    </div>
                </div>
                <p style={{ color: "#64748b", fontSize: "0.85rem", marginBottom: "12px" }}>
                    Orders for a later slot are checked against these settings. A valid scheduled order is accepted even while the store is closed.
                    The current app shows 2-hour slots from 8 AM to 10 PM; keep that until the next app update, which reads these settings.
                </p>
                <div className="row g-3">
                    <div className="col-md-3">
                        <label className="form-label fw-bold">First slot starts</label>
                        <select className="form-select" value={startHour} onChange={(e) => setStartHour(Number(e.target.value))}>
                            {hourOptions.slice(0, 24).map((h) => <option key={h} value={h}>{hourLabel(h)}</option>)}
                        </select>
                    </div>
                    <div className="col-md-3">
                        <label className="form-label fw-bold">Last slot ends</label>
                        <select className="form-select" value={endHour} onChange={(e) => setEndHour(Number(e.target.value))}>
                            {hourOptions.slice(1).map((h) => <option key={h} value={h}>{hourLabel(h)}</option>)}
                        </select>
                    </div>
                    <div className="col-md-3">
                        <label className="form-label fw-bold">Slot length</label>
                        <select className="form-select" value={interval} onChange={(e) => setIntervalMinutes(e.target.value)}>
                            {[30, 60, 90, 120, 180, 240].map((m) => <option key={m} value={m}>{m < 60 ? `${m} min` : `${m / 60} hour${m === 60 ? "" : "s"}`}</option>)}
                        </select>
                    </div>
                    <div className="col-md-3">
                        <label className="form-label fw-bold">Minimum notice (minutes)</label>
                        <input type="number" min="0" max="1440" className="form-control" value={leadMinutes} onChange={(e) => setLeadMinutes(e.target.value)} />
                    </div>
                    <div className="col-md-3">
                        <label className="form-label fw-bold">Days ahead</label>
                        <input type="number" min="0" max="60" className="form-control" value={maxDays} onChange={(e) => setMaxDays(e.target.value)} />
                    </div>
                    <div className="col-md-4">
                        <label className="form-label fw-bold">Max orders per slot</label>
                        <input type="number" min="1" max="1000" className="form-control" value={maxOrders} placeholder="No limit"
                            onChange={(e) => setMaxOrders(e.target.value)} />
                    </div>
                </div>
                {preview && (
                    <div className="mt-3" style={{ fontSize: "0.85rem", color: "#334155" }}>
                        <b>Customers see now:</b>{" "}
                        {!preview.Enabled ? "scheduling is off" : tomorrow
                            ? <>{tomorrow.DayLabel}: {tomorrow.Slots.map((s) => s.Label + (s.Full ? " (full)" : "")).join(" · ")} — {preview.Days.length} day(s) bookable</>
                            : "no slots left in the bookable days"}
                    </div>
                )}
            </div>

            <div className="text-end">
                <button type="submit" className="btn btn-success" disabled={saving}>
                    {saving ? "Saving..." : "Save notice & slots"}
                </button>
            </div>
        </form>
    );
}

export default StoreNoticeSlotsCard;
