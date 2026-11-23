import React, { useState } from "react";
import TopNav from "../Navbar/topNav";
import SideNav from "../Navbar/sideNav";
import dashboardclasses from "./dashboard.module.css";
import { useNavigate } from "react-router-dom";
import { Services } from "../../Services";
import { toast } from "react-toastify";

const EXPORTS = [
    { id: "productdetails", title: "Products", text: "Every product and pack with prices and stock." },
    { id: "orderdetails", title: "Orders", text: "All orders with customer, amounts, payment and status." },
    { id: "pendingproductscsv", title: "Orders waiting for pickup", text: "Orders with a rider assigned, one row per product, to help packing." },
];

// Data exports: the server makes a CSV and returns a short-lived link; the browser downloads it.
function Exports() {
    const Navigate = useNavigate();
    const token = { Authorization: `token ${sessionStorage.getItem("token")}` };
    const [busy, setBusy] = useState(null);

    const download = (id) => {
        setBusy(id);
        Services.downloadcsv("GET", null, token, id)
            .then((res) => {
                setBusy(null);
                if (res.Status === 1 && res.File) {
                    // Same tab: a new window opened after waiting is blocked by pop-up blockers.
                    const a = document.createElement("a");
                    a.href = res.File;
                    a.rel = "noopener";
                    document.body.appendChild(a);
                    a.click();
                    a.remove();
                    toast.success("Download started");
                } else {
                    toast.error(res.Message || "Could not make the file");
                    if (res.Message === "Token expired") Navigate("/");
                }
            })
            .catch(() => {
                setBusy(null);
                toast.error("Could not make the file. Please try again.");
            });
    };

    return (
        <div className={dashboardclasses["dashboard-wrapper"]}>
            <div className={dashboardclasses["dashboard-leftside"]}>
                <SideNav isactive="operations" />
            </div>
            <div className={dashboardclasses["dashboard-rightside"]}>
                <TopNav />
                <div className={dashboardclasses.CategoryWrapper}>
                    <h3>Data exports</h3>
                    <p style={{ color: "#64748b" }}>Download spreadsheets (CSV, opens in Excel or Google Sheets).</p>
                    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))", gap: 16, maxWidth: 1100 }}>
                        {EXPORTS.map((x) => (
                            <div key={x.id} className="card shadow-sm p-3" style={{ borderRadius: 12 }}>
                                <h5 style={{ fontWeight: 700, marginBottom: 6 }}>{x.title}</h5>
                                <p style={{ color: "#64748b", fontSize: "0.88rem", flex: 1 }}>{x.text}</p>
                                <button type="button" className="btn btn-success" disabled={busy !== null} onClick={() => download(x.id)}>
                                    {busy === x.id ? "Preparing…" : "Download"}
                                </button>
                            </div>
                        ))}
                    </div>
                </div>
            </div>
        </div>
    );
}

export default Exports;
