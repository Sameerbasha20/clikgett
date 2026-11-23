import React, { useEffect, useState } from "react";
import { toast } from "react-toastify";
import { Services } from "../../../Services";

// Settings: the signed-in admin's own mobile number for "Login with OTP" on the login page.
// The form stays closed until "Change number" is clicked, and autofill is switched off, so the
// browser doesn't put the saved login (email / password) into these boxes.
function MyLoginMobileCard() {
    const [current, setCurrent] = useState(null);
    const [open, setOpen] = useState(false);
    const [mobile, setMobile] = useState("");
    const [password, setPassword] = useState("");
    const [saving, setSaving] = useState(false);

    const load = () => {
        Services.getMyLoginMobile()
            .then((res) => setCurrent(res && res.Status === 1 ? res : null))
            .catch(() => setCurrent(null));
    };
    useEffect(load, []);

    const close = () => {
        setOpen(false);
        setMobile("");
        setPassword("");
    };

    const save = (e) => {
        e.preventDefault();
        if (!/^[6-9]\d{9}$/.test(mobile)) {
            toast.error("Enter a 10-digit mobile number");
            return;
        }
        if (!password) {
            toast.error("Enter your current password");
            return;
        }
        setSaving(true);
        Services.setMyLoginMobile({ MobileNumber: mobile, Password: password })
            .then((res) => {
                setSaving(false);
                if (res && res.Status === 1) {
                    toast.success(res.Message);
                    close();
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

    const hasMobile = current && current.HasMobile;
    return (
        <div className="card p-4 shadow-sm mb-4" style={{ maxWidth: "900px" }}>
            <h4 style={{ borderBottom: "2px solid #e2e8f0", paddingBottom: "10px", marginBottom: "14px" }}>Your Login Mobile</h4>
            <div className="d-flex flex-wrap align-items-center justify-content-between gap-3">
                <p style={{ color: "#64748b", fontSize: "0.9rem", margin: 0 }}>
                    "Login with OTP" on the login page sends a code to:{" "}
                    <b style={{ color: hasMobile ? "#15803d" : "#b91c1c" }}>
                        {current ? (hasMobile ? current.Mobile : "not set (Login with OTP won't work yet)") : "…"}
                    </b>
                </p>
                {!open && (
                    <button type="button" className="btn btn-outline-success" onClick={() => setOpen(true)}>
                        {hasMobile ? "Change number" : "Add number"}
                    </button>
                )}
            </div>
            {open && (
                <form onSubmit={save} autoComplete="off" className="mt-3">
                    <div className="row g-3 align-items-end">
                        <div className="col-md-4">
                            <label className="form-label fw-bold" htmlFor="login-mobile-new">New mobile number</label>
                            <input id="login-mobile-new" name="login-mobile-new" className="form-control"
                                type="tel" inputMode="numeric" autoComplete="off" maxLength={10} placeholder="10-digit number"
                                value={mobile} onChange={(e) => setMobile(e.target.value.replace(/\D/g, "").slice(0, 10))} autoFocus />
                        </div>
                        <div className="col-md-4">
                            <label className="form-label fw-bold" htmlFor="login-mobile-password">Your current password</label>
                            <input id="login-mobile-password" name="login-mobile-password" className="form-control"
                                type="password" autoComplete="new-password"
                                value={password} onChange={(e) => setPassword(e.target.value)} />
                        </div>
                        <div className="col-md-4 d-flex gap-2">
                            <button type="button" className="btn btn-light border w-50" onClick={close} disabled={saving}>Cancel</button>
                            <button type="submit" className="btn btn-success w-50" disabled={saving}>{saving ? "Saving..." : "Save"}</button>
                        </div>
                    </div>
                    <small className="text-muted d-block mt-2">We ask for your password so nobody else can change where your login code goes.</small>
                </form>
            )}
        </div>
    );
}

export default MyLoginMobileCard;
