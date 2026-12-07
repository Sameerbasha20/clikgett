import React, { useEffect, useMemo, useState } from "react";
import TopNav from "../../Navbar/topNav";
import SideNav from "../../Navbar/sideNav";
import dashboardclasses from "../dashboard.module.css";
import { Services } from "../../../Services";
import { toast } from "react-toastify";
import { FaFont, FaSearch, FaUndo } from "react-icons/fa";

// Every text the customer app shows (backend: services/AppTexts.js, list made from the app code).
// The admin changes a text here; the app picks it up the next time it opens. Values the app fills in
// are written {like_this} and must stay in the text.
const slots = (s) => [...new Set(String(s || "").match(/\{[a-zA-Z_][a-zA-Z0-9_]*\}/g) || [])].sort();
const sameSlots = (a, b) => JSON.stringify(slots(a)) === JSON.stringify(slots(b));

function AppTexts() {
    const token = sessionStorage.getItem("token");
    const [loading, setLoading] = useState(true);
    const [sections, setSections] = useState([]);
    const [edits, setEdits] = useState({}); // key -> new text (only the ones changed on this page)
    const [query, setQuery] = useState("");
    const [section, setSection] = useState("");
    const [onlyChanged, setOnlyChanged] = useState(false);
    const [saving, setSaving] = useState(false);

    const load = async () => {
        setLoading(true);
        try {
            const res = await Services.getAppTexts(token);
            if (res?.Status === 1) {
                setSections(res.sections || []);
                setEdits({});
            } else toast.error(res?.Message || "Could not load the app texts");
        } catch (e) {
            toast.error("Could not load the app texts");
        }
        setLoading(false);
    };
    useEffect(() => { load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

    const all = useMemo(() => sections.flatMap((s) => s.texts.map((t) => ({ ...t, section: s.name }))), [sections]);
    const changedCount = all.filter((t) => t.changed).length;

    const shown = useMemo(() => {
        const q = query.trim().toLowerCase();
        return sections
            .filter((s) => !section || s.name === section)
            .map((s) => ({
                ...s,
                texts: s.texts.filter((t) => {
                    if (onlyChanged && !t.changed && edits[t.key] === undefined) return false;
                    if (!q) return true;
                    const now = edits[t.key] !== undefined ? edits[t.key] : t.value;
                    return [t.default, now, t.label, t.key].some((x) => String(x || "").toLowerCase().includes(q));
                }),
            }))
            .filter((s) => s.texts.length);
    }, [sections, section, query, onlyChanged, edits]);

    const pending = Object.keys(edits);
    const problems = pending
        .map((key) => all.find((t) => t.key === key))
        .filter((t) => t && String(edits[t.key]).trim() !== "" && !sameSlots(edits[t.key], t.default));

    const save = async () => {
        if (!pending.length) return;
        if (problems.length) {
            toast.error(`Keep the {values} as they are in: ${problems.map((p) => p.label).join(", ")}`);
            return;
        }
        setSaving(true);
        try {
            const res = await Services.saveAppTexts({ Texts: edits }, token);
            if (res?.Status === 1) {
                toast.success(res.Message || "Saved");
                await load();
            } else toast.error(res?.Message || "Could not save");
        } catch (e) {
            toast.error("Could not save");
        }
        setSaving(false);
    };

    const setText = (t, v) => {
        setEdits((e) => {
            const next = { ...e };
            if (v === t.value) delete next[t.key];
            else next[t.key] = v;
            return next;
        });
    };

    return (
        <div className={dashboardclasses["dashboard-wrapper"]}>
            <div className={dashboardclasses["dashboard-leftside"]}>
                <SideNav isactive="app-texts" />
            </div>
            <div className={dashboardclasses["dashboard-rightside"]}>
                <TopNav />
                <div className={dashboardclasses.CategoryWrapper} style={{ padding: 20 }}>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
                        <h3 style={{ display: "flex", alignItems: "center", gap: 8, margin: 0 }}><FaFont color="#047857" /> App Texts</h3>
                        <button type="button" className="btn btn-success" disabled={!pending.length || saving} onClick={save}>
                            {saving ? "Saving..." : pending.length ? `Save ${pending.length} change${pending.length === 1 ? "" : "s"}` : "Save"}
                        </button>
                    </div>
                    <p style={{ color: "#64748b", marginTop: 6 }}>
                        Every text the customer app shows. Change one here and the app shows it the next time a customer opens it, no app update needed.
                        Words in <code>{"{curly brackets}"}</code> are filled in by the app (amounts, names, counts): keep them in the text.
                        Clear a text or press <FaUndo size={10} /> to go back to the app's own text.
                    </p>
                    <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center", marginBottom: 12 }}>
                        <div style={{ position: "relative", flex: "1 1 240px" }}>
                            <FaSearch style={{ position: "absolute", left: 10, top: 11, color: "#94a3b8" }} size={13} />
                            <input className="form-control" style={{ paddingLeft: 30 }} placeholder="Search texts" value={query} onChange={(e) => setQuery(e.target.value)} />
                        </div>
                        <select className="form-select" style={{ flex: "0 1 240px" }} value={section} onChange={(e) => setSection(e.target.value)}>
                            <option value="">All screens ({all.length})</option>
                            {sections.map((s) => <option key={s.name} value={s.name}>{s.name} ({s.texts.length})</option>)}
                        </select>
                        <label style={{ display: "flex", alignItems: "center", gap: 6, margin: 0 }}>
                            <input type="checkbox" checked={onlyChanged} onChange={(e) => setOnlyChanged(e.target.checked)} />
                            Only changed ({changedCount})
                        </label>
                    </div>

                    {loading ? <p>Loading...</p> : shown.length === 0 ? <p style={{ color: "#64748b" }}>No texts match.</p> : shown.map((s) => (
                        <div key={s.name} style={{ marginBottom: 18 }}>
                            <h5 style={{ color: "#047857", fontWeight: 800, borderBottom: "1px solid #e2e8f0", paddingBottom: 4 }}>{s.name}</h5>
                            {s.texts.map((t) => {
                                const now = edits[t.key] !== undefined ? edits[t.key] : t.value;
                                const dirty = edits[t.key] !== undefined;
                                const isChanged = dirty ? String(now).trim() !== "" && now !== t.default : t.changed;
                                const bad = dirty && String(now).trim() !== "" && !sameSlots(now, t.default);
                                const long = t.default.length > 60 || t.default.includes("\n");
                                return (
                                    <div key={t.key} style={{ display: "grid", gridTemplateColumns: "minmax(160px, 1fr) minmax(220px, 2fr) auto", gap: 8, alignItems: "start", padding: "6px 0", borderBottom: "1px dashed #f1f5f9" }}>
                                        <div style={{ fontSize: "0.8rem" }}>
                                            <div style={{ fontWeight: 700, color: "#334155" }}>{t.label}</div>
                                            {isChanged && <div style={{ color: "#64748b" }}>App's own: {t.default}</div>}
                                            {isChanged && <span style={{ background: "#fef3c7", color: "#92400e", borderRadius: 20, padding: "0 8px", fontSize: "0.7rem", fontWeight: 700 }}>Changed</span>}
                                        </div>
                                        <div>
                                            {long ? (
                                                <textarea className="form-control form-control-sm" rows={2} value={now} maxLength={2000}
                                                    style={{ borderColor: bad ? "#dc2626" : dirty ? "#10b981" : undefined }} onChange={(e) => setText(t, e.target.value)} />
                                            ) : (
                                                <input className="form-control form-control-sm" value={now} maxLength={2000}
                                                    style={{ borderColor: bad ? "#dc2626" : dirty ? "#10b981" : undefined }} onChange={(e) => setText(t, e.target.value)} />
                                            )}
                                            {bad && <div style={{ color: "#dc2626", fontSize: "0.75rem" }}>Keep exactly these: {slots(t.default).join(" ") || "no {values}"}</div>}
                                        </div>
                                        <button type="button" className="btn btn-sm btn-outline-secondary" title="Use the app's own text"
                                            disabled={!isChanged && !dirty} onClick={() => setText(t, t.changed ? "" : t.value)}>
                                            <FaUndo size={11} />
                                        </button>
                                    </div>
                                );
                            })}
                        </div>
                    ))}
                </div>
            </div>
        </div>
    );
}

export default AppTexts;
