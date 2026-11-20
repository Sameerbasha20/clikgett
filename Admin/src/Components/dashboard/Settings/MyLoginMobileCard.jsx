import React, { useEffect, useState } from "react";
import { toast } from "react-toastify";
import { Services } from "../../../Services";

// Settings: the signed-in admin's own mobile number for "Login with OTP" on the login page.
function MyLoginMobileCard() {
    const [current, setCurrent] = useState(null);
    const [mobile, setMobile] = useState("");
    const [password, setPassword] = useState("");
    const [saving, setSaving] = useState(false);

    const load = () => {
        Services.getMyLoginMobile()
            .then((res) => setCurrent(res && res.Status === 1 ? res : null))
            .catch(() => setCurrent(null));
    };
    useEffect(load, []);

    const save = (e) => {
        e.preventDefault();
        setSaving(true);
        Services.setMyLoginMobile({ MobileNumber: mobile.trim(), Password: password })
            .then((res) => {
                setSaving(false);
                if (res && res.Status === 1) {
                    toast.success(res.Message);
                    setMobile("");
                    setPassword("");
                    load();
                } else {
                    toast.error((res && res.Message) || "Could not save the number");
                }
            })
            .catch(() => {
                setSaving(false);
                toast.error("Could not save the number");
            });
    };

    return (
        <form onSubmit={save} className="card p-4 shadow-sm mb-4" style={{ maxWidth: "900px" }}>
            <h4 style={{ borderBottom: "2px solid #e2e8f0", paddingBottom: "10px", marginBottom: "14px" }}>Your Login Mobile</h4>
            <p style={{ color: "#64748b", fontSize: "0.85rem", marginBottom: "12px" }}>
                "Login with OTP" on the login page sends a code to this number. Current number:{" "}
                <b style={{ color: current && current.HasMobile ? "#15803d" : "#b91c1c" }}>
                    {current ? (current.HasMobile ? current.Mobile : "not set (Login with OTP won't work yet)") : "…"}
                </b>
            </p>
            <div className="row g-3 align-items-end">
                <div className="col-md-4">
                    <label className="form-label fw-bold">New mobile number</label>
                    <input className="form-control" inputMode="numeric" maxLength={14} placeholder="10-digit number"
                        value={mobile} onChange={(e) => setMobile(e.target.value)} required />
                </div>
                <div className="col-md-4">
                    <label className="form-label fw-bold">Your current password</label>
                    <input className="form-control" type="password" autoComplete="current-password"
                        value={password} onChange={(e) => setPassword(e.target.value)} required />
                </div>
                <div className="col-md-4">
                    <button type="submit" className="btn btn-success w-100" disabled={saving}>{saving ? "Saving..." : "Save login mobile"}</button>
                </div>
            </div>
        </form>
    );
}

export default MyLoginMobileCard;
