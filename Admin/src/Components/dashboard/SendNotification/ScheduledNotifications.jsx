import React, { useEffect, useState } from "react";
import TopNav from "../../Navbar/topNav";
import SideNav from "../../Navbar/sideNav";
import dashboardclasses from "../dashboard.module.css";
import { Services } from "../../../Services";
import { toast } from "react-toastify";
import { FaCalendarAlt, FaPlus, FaPause, FaPlay, FaTrash, FaEdit, FaImage } from "react-icons/fa";
import AudienceEditor, { audienceForSave } from "../Promotions/AudienceEditor";

// Scheduled push notifications (backend: services/ScheduledPushes.js). Times are India time.
const DAYS = [
    { v: 1, label: "Mon" }, { v: 2, label: "Tue" }, { v: 3, label: "Wed" }, { v: 4, label: "Thu" },
    { v: 5, label: "Fri" }, { v: 6, label: "Sat" }, { v: 0, label: "Sun" },
];
const MAX_IMAGE_MB = 1;
const EMPTY = {
    Title: "", Message: "", ImageUrl: "", RepeatType: "weekly", Days: [1], SendTime: "09:00",
    SendDate: "", StartDate: "", EndDate: "", Audience: {},
};
const time12 = (hhmm) => {
    const [h, m] = String(hhmm || "00:00").split(":").map(Number);
    return `${((h + 11) % 12) + 1}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
};

function WeekView({ schedules, onEdit }) {
    const repeating = schedules.filter((s) => s.Status === 1 && (s.RepeatType === "daily" || s.RepeatType === "weekly"));
    return (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(7, minmax(110px, 1fr))", gap: 6, overflowX: "auto", marginBottom: 16 }}>
            {DAYS.map((d) => {
                const items = repeating
                    .filter((s) => s.RepeatType === "daily" || (s.Days || []).includes(d.v))
                    .sort((a, b) => a.SendTime.localeCompare(b.SendTime));
                return (
                    <div key={d.v} style={{ background: "#f8fafc", border: "1px solid #e2e8f0", borderRadius: 10, padding: 8, minHeight: 90 }}>
                        <div style={{ fontWeight: 800, fontSize: "0.85rem", marginBottom: 6, color: "#047857" }}>{d.label}</div>
                        {items.length === 0 && <div style={{ color: "#94a3b8", fontSize: "0.75rem" }}>Nothing</div>}
                        {items.map((s) => (
                            <button key={s.ID} type="button" onClick={() => onEdit(s)}
                                style={{ display: "block", width: "100%", textAlign: "left", background: "#fff", border: "1px solid #d1fae5", borderRadius: 8, padding: "4px 6px", marginBottom: 4, fontSize: "0.75rem", cursor: "pointer" }}>
                                <b>{time12(s.SendTime)}</b><br />
                                <span style={{ color: "#334155" }}>{s.Title}</span>
                            </button>
                        ))}
                    </div>
                );
            })}
        </div>
    );
}

function ScheduledNotifications() {
    const token = sessionStorage.getItem("token");
    const [loading, setLoading] = useState(true);
    const [schedules, setSchedules] = useState([]);
    const [form, setForm] = useState(null); // null = closed
    const [editId, setEditId] = useState(null);
    const [saving, setSaving] = useState(false);
    const [uploading, setUploading] = useState(false);
    const [reach, setReach] = useState(null);
    const [testMobile, setTestMobile] = useState("");

    const load = () => {
        setLoading(true);
        Services.getScheduledPushes(token)
            .then((res) => {
                setLoading(false);
                if (res && res.Status === 1) setSchedules(res.Schedules || []);
                else toast.error((res && res.Message) || "Could not load the schedules");
            })
            .catch(() => { setLoading(false); toast.error("Could not load the schedules"); });
    };
    useEffect(load, []); // eslint-disable-line react-hooks/exhaustive-deps

    const open = (s) => {
        setReach(null);
        if (s) {
            setEditId(s.ID);
            setForm({
                Title: s.Title, Message: s.Message, ImageUrl: s.ImageUrl || "", RepeatType: s.RepeatType,
                Days: s.Days && s.Days.length ? s.Days : [1], SendTime: s.SendTime, SendDate: s.SendDate || "",
                StartDate: s.StartDate || "", EndDate: s.EndDate || "", Audience: s.Audience || {},
            });
        } else {
            setEditId(null);
            setForm({ ...EMPTY });
        }
        window.scrollTo({ top: 0, behavior: "smooth" });
    };
    const set = (patch) => setForm((f) => ({ ...f, ...patch }));
    const body = () => JSON.stringify({ ...form, Audience: audienceForSave(form.Audience) });

    const save = () => {
        setSaving(true);
        const call = editId ? Services.updateScheduledPush(editId, body(), token) : Services.createScheduledPush(body(), token);
        call.then((res) => {
            setSaving(false);
            if (res && res.Status === 1) {
                toast.success(res.Message || "Saved");
                setForm(null);
                load();
            } else toast.error((res && res.Message) || "Could not save");
        }).catch(() => { setSaving(false); toast.error("Could not save"); });
    };

    const countReach = () => {
        setReach("…");
        Services.previewScheduledPush(JSON.stringify({ Audience: audienceForSave(form.Audience) }), token)
            .then((res) => setReach(res && res.Status === 1 ? res.Customers : null))
            .catch(() => setReach(null));
    };

    const sendTest = () => {
        Services.testScheduledPush(JSON.stringify({ ...form, TestMobile: testMobile }), token)
            .then((res) => (res && res.Status === 1 ? toast.success(res.Message) : toast.error((res && res.Message) || "Could not send the test")))
            .catch(() => toast.error("Could not send the test"));
    };

    const toggle = (s) => {
        Services.setScheduledPushStatus(s.ID, JSON.stringify({ Active: s.Status !== 1 }), token)
            .then((res) => { if (res && res.Status === 1) { toast.success(res.Message); load(); } else toast.error((res && res.Message) || "Could not change it"); });
    };
    const remove = (s) => {
        if (!window.confirm(`Delete the schedule "${s.Title}"?`)) return;
        Services.deleteScheduledPush(s.ID, token)
            .then((res) => { if (res && res.Status === 1) { toast.success(res.Message); load(); } else toast.error((res && res.Message) || "Could not delete it"); });
    };

    const upload = async (e) => {
        const file = e.target.files && e.target.files[0];
        e.target.value = "";
        if (!file) return;
        if (!/^image\/(png|jpe?g|webp|gif)$/.test(file.type)) { toast.error("Choose a PNG, JPG, WebP or GIF picture"); return; }
        if (file.size > MAX_IMAGE_MB * 1024 * 1024) { toast.error(`The picture must be ${MAX_IMAGE_MB} MB or smaller`); return; }
        setUploading(true);
        try {
            const ext = file.type === "image/gif" ? "gif" : file.type === "image/png" ? "png" : file.type === "image/webp" ? "webp" : "jpg";
            const { location } = await Services.uploadFile(new File([file], `notification-${Date.now()}.${ext}`, { type: file.type }), "Notifications");
            set({ ImageUrl: location });
        } catch (err) {
            toast.error(err.message || "Could not upload the picture");
        }
        setUploading(false);
    };

    const card = { background: "#fff", border: "1px solid #e2e8f0", borderRadius: 12, padding: 16 };
    const lab = { fontWeight: 600, fontSize: "0.85rem" };
    const statusChip = (s) => {
        const map = { 1: ["On", "#047857", "#d1fae5"], 0: ["Paused", "#92400e", "#fef3c7"], 2: ["Sent", "#475569", "#e2e8f0"] };
        const [t, c, b] = map[s.Status] || ["?", "#475569", "#e2e8f0"];
        return <span style={{ background: b, color: c, borderRadius: 20, padding: "2px 10px", fontSize: "0.75rem", fontWeight: 700 }}>{t}</span>;
    };

    return (
        <div className={dashboardclasses["dashboard-wrapper"]}>
            <div className={dashboardclasses["dashboard-leftside"]}>
                <SideNav isactive="scheduled-notifications" />
            </div>
            <div className={dashboardclasses["dashboard-rightside"]}>
                <TopNav />
                <div className={dashboardclasses.CategoryWrapper} style={{ padding: 20 }}>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
                        <h3 style={{ display: "flex", alignItems: "center", gap: 8, margin: 0 }}><FaCalendarAlt color="#047857" /> Scheduled Notifications</h3>
                        {!form && <button type="button" className="btn btn-success" onClick={() => open(null)}><FaPlus size={11} /> New schedule</button>}
                    </div>
                    <p style={{ color: "#64748b", marginTop: 6 }}>
                        Push notifications that go out by themselves: once, every day, or on chosen week days at a set time (India time).
                        Each one also appears in the customers' notification list in the app. A send more than 30 minutes late
                        (for example while the server restarts) is skipped, never sent twice.
                    </p>

                    {form && (
                        <div style={{ ...card, marginBottom: 16, borderColor: "#86efac" }}>
                            <h5 style={{ marginTop: 0 }}>{editId ? "Edit schedule" : "New schedule"}</h5>
                            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))", gap: 16 }}>
                                <div>
                                    <div className="mb-2">
                                        <label style={lab}>Title ({65 - form.Title.length} left)</label>
                                        <input className="form-control" maxLength={65} value={form.Title} onChange={(e) => set({ Title: e.target.value })} />
                                    </div>
                                    <div className="mb-2">
                                        <label style={lab}>Message</label>
                                        <textarea className="form-control" rows={3} maxLength={500} value={form.Message} onChange={(e) => set({ Message: e.target.value })} />
                                    </div>
                                    <div className="mb-2">
                                        <label style={lab}><FaImage /> Picture (optional)</label>
                                        <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                                            <input type="file" accept="image/png,image/jpeg,image/webp,image/gif" onChange={upload} disabled={uploading} />
                                            {uploading && <small style={{ color: "#0e9f6e" }}>Uploading…</small>}
                                            {form.ImageUrl && (
                                                <>
                                                    <img src={form.ImageUrl} alt="" style={{ height: 48, borderRadius: 6 }} />
                                                    <button type="button" className="btn btn-sm btn-outline-danger" onClick={() => set({ ImageUrl: "" })}>Remove</button>
                                                </>
                                            )}
                                        </div>
                                    </div>

                                    <div className="mb-2">
                                        <label style={lab}>Repeat</label>
                                        <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                                            {[["once", "Once"], ["daily", "Every day"], ["weekly", "Chosen week days"]].map(([v, t]) => (
                                                <button key={v} type="button" className={`btn btn-sm ${form.RepeatType === v ? "btn-success" : "btn-outline-success"}`}
                                                    onClick={() => set({ RepeatType: v })}>{t}</button>
                                            ))}
                                        </div>
                                    </div>
                                    {form.RepeatType === "weekly" && (
                                        <div className="mb-2" style={{ display: "flex", gap: 4, flexWrap: "wrap" }}>
                                            {DAYS.map((d) => {
                                                const on = form.Days.includes(d.v);
                                                return (
                                                    <button key={d.v} type="button" className={`btn btn-sm ${on ? "btn-success" : "btn-outline-secondary"}`}
                                                        onClick={() => set({ Days: on ? form.Days.filter((x) => x !== d.v) : [...form.Days, d.v] })}>{d.label}</button>
                                                );
                                            })}
                                        </div>
                                    )}
                                    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(130px, 1fr))", gap: 8 }}>
                                        {form.RepeatType === "once" && (
                                            <div><label style={lab}>Date</label>
                                                <input type="date" className="form-control" value={form.SendDate} onChange={(e) => set({ SendDate: e.target.value })} /></div>
                                        )}
                                        <div><label style={lab}>Time (India)</label>
                                            <input type="time" className="form-control" value={form.SendTime} onChange={(e) => set({ SendTime: e.target.value })} /></div>
                                        {form.RepeatType !== "once" && (
                                            <>
                                                <div><label style={lab}>From (optional)</label>
                                                    <input type="date" className="form-control" value={form.StartDate} onChange={(e) => set({ StartDate: e.target.value })} /></div>
                                                <div><label style={lab}>Until (optional)</label>
                                                    <input type="date" className="form-control" value={form.EndDate} onChange={(e) => set({ EndDate: e.target.value })} /></div>
                                            </>
                                        )}
                                    </div>
                                </div>

                                <div>
                                    <AudienceEditor value={form.Audience} onChange={(a) => { set({ Audience: a }); setReach(null); }} what="this notification" />
                                    <div style={{ marginTop: 8, display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                                        <button type="button" className="btn btn-sm btn-outline-primary" onClick={countReach}>How many customers?</button>
                                        {reach !== null && <span style={{ fontWeight: 700 }}>{reach === "…" ? "Counting…" : `${reach} customer${reach === 1 ? "" : "s"} with notifications on`}</span>}
                                    </div>
                                    <div style={{ marginTop: 12, display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
                                        <input className="form-control form-control-sm" style={{ maxWidth: 170 }} placeholder="Test mobile number"
                                            value={testMobile} onChange={(e) => setTestMobile(e.target.value)} />
                                        <button type="button" className="btn btn-sm btn-outline-success" disabled={uploading} onClick={sendTest}>Send a test now</button>
                                    </div>
                                </div>
                            </div>
                            <div style={{ marginTop: 14, display: "flex", gap: 8 }}>
                                <button type="button" className="btn btn-primary" disabled={saving || uploading} onClick={save}>{saving ? "Saving…" : editId ? "Save changes" : "Schedule it"}</button>
                                <button type="button" className="btn btn-outline-secondary" onClick={() => setForm(null)}>Cancel</button>
                            </div>
                        </div>
                    )}

                    {loading ? <p>Loading…</p> : (
                        <>
                            <h6 style={{ fontWeight: 700 }}>This week</h6>
                            <WeekView schedules={schedules} onEdit={open} />

                            <h6 style={{ fontWeight: 700 }}>All schedules</h6>
                            {schedules.length === 0 && <p style={{ color: "#64748b" }}>No schedules yet. Press "New schedule" to add one.</p>}
                            <div style={{ display: "grid", gap: 8 }}>
                                {schedules.map((s) => (
                                    <div key={s.ID} style={{ ...card, display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap", opacity: s.Status === 2 ? 0.7 : 1 }}>
                                        {s.ImageUrl && <img src={s.ImageUrl} alt="" style={{ width: 56, height: 56, objectFit: "cover", borderRadius: 8 }} />}
                                        <div style={{ flex: "1 1 260px", minWidth: 0 }}>
                                            <div style={{ fontWeight: 700 }}>{s.Title} {statusChip(s)}</div>
                                            <div style={{ color: "#475569", fontSize: "0.85rem", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{s.Message}</div>
                                            <div style={{ fontSize: "0.8rem", marginTop: 2 }}>
                                                <b>{s.WhenText}</b> · {s.AudienceText}
                                            </div>
                                            <div style={{ fontSize: "0.75rem", color: "#64748b" }}>
                                                {s.NextSend ? `Next: ${s.NextSend}` : "No more sends"}
                                                {s.LastSentKey ? ` · Last: ${s.LastSentKey} to ${s.LastSentCount}` : ""}
                                                {s.TotalSent ? ` · ${s.TotalSent} sent in all` : ""}
                                            </div>
                                        </div>
                                        <div style={{ display: "flex", gap: 6 }}>
                                            <button type="button" className="btn btn-sm btn-outline-primary" title="Edit" onClick={() => open(s)}><FaEdit /></button>
                                            {s.Status !== 2 && (
                                                <button type="button" className="btn btn-sm btn-outline-warning" title={s.Status === 1 ? "Pause" : "Turn on"} onClick={() => toggle(s)}>
                                                    {s.Status === 1 ? <FaPause /> : <FaPlay />}
                                                </button>
                                            )}
                                            <button type="button" className="btn btn-sm btn-outline-danger" title="Delete" onClick={() => remove(s)}><FaTrash /></button>
                                        </div>
                                    </div>
                                ))}
                            </div>
                        </>
                    )}
                </div>
            </div>
        </div>
    );
}

export default ScheduledNotifications;
