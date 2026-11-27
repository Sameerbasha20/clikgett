import React, { useState, useEffect } from "react";
import TopNav from "../../Navbar/topNav";
import SideNav from "../../Navbar/sideNav";
import dashboardclasses from "../dashboard.module.css";
import { Services } from "../../../Services";
import { toast } from "react-toastify";
import { css } from "@emotion/react";
import ScaleLoader from "react-spinners/ScaleLoader";
import { useNavigate } from "react-router-dom";
import { useForm } from "react-hook-form";
import Spinner from "../updateBulk/LoaderModal";
window.Buffer = window.Buffer || require("buffer").Buffer;
function UpdatePrice() {
    const Navigate = useNavigate();
    const {
        register,
        handleSubmit,
        reset,
        watch,
        formState: { errors },
    } = useForm();
    const title = watch("Title") || "";
    const message = watch("Message") || "";

    let [loading, setLoading] = useState(true);
    let [uploadSpinner, setUploadSpinner] = useState(false);
    const token = { Authorization: `token ${sessionStorage.getItem("token")}` };

    // Optional picture: JPG, PNG, WebP or an animated GIF.
    const [imageUrl, setImageUrl] = useState("");
    const [imageName, setImageName] = useState("");
    const [imageUploading, setImageUploading] = useState(false);
    // Android only shows notification pictures up to 1 MB.
    const MAX_IMAGE_MB = 1;
    const [testMobile, setTestMobile] = useState("");
    const [testing, setTesting] = useState(false);

    const onPickImage = async (e) => {
        const file = e.target.files && e.target.files[0];
        e.target.value = "";
        if (!file) return;
        if (!["image/png", "image/jpeg", "image/jpg", "image/webp", "image/gif"].includes(file.type)) {
            toast.error("Please choose a JPG, PNG, WebP or GIF image");
            return;
        }
        if (file.size > MAX_IMAGE_MB * 1024 * 1024) {
            toast.error(`The picture must be ${MAX_IMAGE_MB} MB or smaller so phones can download it quickly`);
            return;
        }
        setImageUploading(true);
        try {
            const ext = file.type === "image/gif" ? "gif" : file.type === "image/png" ? "png" : file.type === "image/webp" ? "webp" : "jpg";
            const named = new File([file], `notification-${Date.now()}.${ext}`, { type: file.type });
            const { location } = await Services.uploadFile(named, "Notifications");
            setImageUrl(location);
            setImageName(file.name);
        } catch (err) {
            toast.error(err.message || "Could not upload the picture");
        }
        setImageUploading(false);
    };

    const override = css`
        display: block;
        margin: 0 auto;
        border-color: red;
    `;

    useEffect(() => {
        setTimeout(() => {
            setLoading(false);
        }, 200);
        // eslint-disable-next-line
    }, []);

    // Send only to one customer's phone first, to see how it looks.
    const sendTest = handleSubmit((data) => {
        if (imageUploading) {
            toast.info("Please wait for the picture to finish uploading");
            return;
        }
        const mobile = testMobile.replace(/\D/g, "").slice(-10);
        if (!/^[6-9]\d{9}$/.test(mobile)) {
            toast.error("Enter the 10-digit mobile number of a customer account to test with");
            return;
        }
        setTesting(true);
        const body = JSON.stringify({ ...data, TestMobile: mobile, ...(imageUrl ? { ImageUrl: imageUrl } : {}) });
        Services.sendNotification("POST", body, token)
            .then((res) => {
                setTesting(false);
                if (res.status === 1) toast.success(res.Message, { autoClose: 5000 });
                else {
                    toast.error(res.Message || "Could not send the test");
                    if (res.Message === "Token expired") Navigate("/");
                }
            })
            .catch(() => {
                setTesting(false);
                toast.error("Could not send the test. Please try again.");
            });
    });

    const onSubmit = (data) => {
        if (imageUploading) {
            toast.info("Please wait for the picture to finish uploading");
            return;
        }
        if (!window.confirm(`Send "${data.Title}" to all customers now?\n\nThis can't be undone.`)) return;
        setUploadSpinner(true);
        let body = JSON.stringify({ ...data, ...(imageUrl ? { ImageUrl: imageUrl } : {}) });
        Services.sendNotification("POST", body, token)
            .then((res) => {
                setUploadSpinner(false);
                if (res.status === 1) {
                    reset();
                    setImageUrl("");
                    setImageName("");
                    toast.success(`${res.Message}`, {
                        position: "top-center",
                        autoClose: 1000,
                        hideProgressBar: true,
                        closeOnClick: true,
                        pauseOnHover: true,
                        draggable: true,
                        progress: undefined,
                    });
                } else if (res.status === 0) {
                    toast.error(`${res.Message}`, {
                        position: "top-center",
                        autoClose: 1000,
                        hideProgressBar: true,
                        closeOnClick: true,
                        pauseOnHover: true,
                        draggable: true,
                        progress: undefined,
                    });
                    if (res.Message === "Token expired") {
                        Navigate("/");
                    }
                }
            })
            .catch((err) => {
                setUploadSpinner(false);
                toast.error("Something went wrong, please try again");
                console.log(err);
            });
    };
    return (
        <>
            {uploadSpinner && <Spinner />}
            <div className={dashboardclasses["dashboard-wrapper"]}>
                <div className={dashboardclasses["dashboard-leftside"]}>
                    <SideNav isactive="notification" />
                </div>
                <div className={dashboardclasses["dashboard-rightside"]}>
                    <TopNav />

                    <div className={dashboardclasses.CategoryWrapper}>
                        <h3>Notification</h3>

                        {loading ? (
                            <div className={dashboardclasses["loader"]}>
                                <ScaleLoader
                                    color={"black"}
                                    loading={true}
                                    css={override}
                                    size={150}
                                />
                            </div>
                        ) : (
                            <>
                                <div
                                    className={
                                        dashboardclasses["notification"]
                                    }>
                                    {/* <label htmlFor="category">File</label> */}
                                    <form onSubmit={handleSubmit(onSubmit)}>
                                        <div
                                            className={
                                                dashboardclasses[
                                                    "notification-formControl"
                                                ]
                                            }>
                                            <label htmlFor="Title">Title</label>
                                            <input
                                                type={"text"}
                                                maxLength={65}
                                                placeholder="e.g. Fresh mangoes are here"
                                                {...register("Title", {
                                                    required: "Please enter a title",
                                                    validate: (v) => v.trim().length > 0 || "Please enter a title",
                                                })}
                                            />
                                            <small style={{ color: "#94a3b8", alignSelf: "flex-end" }}>{title.length}/65</small>
                                            {errors?.Title && (
                                                <p
                                                    className={
                                                        dashboardclasses[
                                                            "error"
                                                        ]
                                                    }>
                                                    {errors?.Title?.message}
                                                </p>
                                            )}
                                        </div>
                                        <div
                                            className={
                                                dashboardclasses[
                                                    "notification-formControl"
                                                ]
                                            }>
                                            <label htmlFor="Message">
                                                Message
                                            </label>
                                            <textarea
                                                placeholder="Enter Message"
                                                rows={6}
                                                maxLength="800"
                                                {...register("Message", {
                                                    required: "Please enter a message",
                                                    validate: (v) => v.trim().length > 0 || "Please enter a message",
                                                })}></textarea>
                                            <small style={{ color: "#94a3b8", alignSelf: "flex-end" }}>{message.length}/800</small>
                                            {errors?.Message && (
                                                <p
                                                    className={
                                                        dashboardclasses[
                                                            "error"
                                                        ]
                                                    }>
                                                    {errors?.Message?.message}
                                                </p>
                                            )}
                                        </div>
                                        <div
                                            className={
                                                dashboardclasses[
                                                    "notification-formControl"
                                                ]
                                            }>
                                            <label htmlFor="NotificationImage">
                                                Picture (optional)
                                            </label>
                                            <input
                                                id="NotificationImage"
                                                type="file"
                                                accept="image/png,image/jpeg,image/webp,image/gif"
                                                onChange={onPickImage}
                                                disabled={imageUploading}
                                            />
                                            <small style={{ color: "#6b7280" }}>
                                                JPG, PNG, WebP or GIF, up to {MAX_IMAGE_MB} MB. Best size: a wide picture, 1024 × 512 (2:1).
                                                The picture shows large in the phone's notification. A GIF plays as an animation inside the
                                                app's Notifications screen; the phone's pop-up shows its first frame (Android does not animate them).
                                            </small>
                                            {imageUploading && <small style={{ color: "#0e9f6e" }}>Uploading picture…</small>}
                                            {imageUrl && (
                                                <div style={{ marginTop: "8px", display: "flex", alignItems: "flex-start", gap: "12px" }}>
                                                    <img
                                                        src={imageUrl}
                                                        alt="Notification preview"
                                                        style={{ maxWidth: "260px", maxHeight: "140px", borderRadius: "8px", border: "1px solid #e5e7eb", objectFit: "cover" }}
                                                    />
                                                    <div>
                                                        <small style={{ display: "block", color: "#374151" }}>{imageName}</small>
                                                        <button
                                                            type="button"
                                                            onClick={() => { setImageUrl(""); setImageName(""); }}
                                                            style={{ marginTop: "6px", background: "none", border: "1px solid #ef4444", color: "#ef4444", borderRadius: "6px", padding: "2px 10px", cursor: "pointer" }}
                                                        >
                                                            Remove picture
                                                        </button>
                                                    </div>
                                                </div>
                                            )}
                                        </div>
                                        {(title || message || imageUrl) && (
                                            <div className={dashboardclasses["notification-formControl"]}>
                                                <label>Preview</label>
                                                <div style={{ maxWidth: 380, background: "#f8fafc", border: "1px solid #e2e8f0", borderRadius: 14, padding: "12px 14px", boxShadow: "0 2px 8px rgba(15,23,42,0.06)" }}>
                                                    <div style={{ fontSize: "0.72rem", color: "#64748b", marginBottom: 4 }}>ClikGett · now</div>
                                                    <div style={{ fontWeight: 700, color: "#0f172a", fontSize: "0.95rem" }}>{title || "Title"}</div>
                                                    <div style={{ color: "#334155", fontSize: "0.88rem", whiteSpace: "pre-wrap", display: "-webkit-box", WebkitLineClamp: 4, WebkitBoxOrient: "vertical", overflow: "hidden" }}>{message || "Message"}</div>
                                                    {imageUrl && <img src={imageUrl} alt="" style={{ marginTop: 8, width: "100%", maxHeight: 170, objectFit: "cover", borderRadius: 10 }} />}
                                                </div>
                                                <small style={{ color: "#64748b" }}>Goes to all customers as soon as you send it.</small>
                                            </div>
                                        )}
                                        <div className={dashboardclasses["notification-formControl"]}>
                                            <label htmlFor="TestMobile">Send a test first (optional)</label>
                                            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                                                <input
                                                    id="TestMobile"
                                                    type="tel"
                                                    inputMode="numeric"
                                                    maxLength={10}
                                                    autoComplete="off"
                                                    placeholder="Customer mobile number"
                                                    value={testMobile}
                                                    onChange={(e) => setTestMobile(e.target.value.replace(/\D/g, "").slice(0, 10))}
                                                    style={{ flex: "1 1 200px", minWidth: 0 }}
                                                />
                                                <button
                                                    type="button"
                                                    onClick={sendTest}
                                                    disabled={testing || imageUploading || uploadSpinner}
                                                    style={{ background: "#fff", color: "#0e9f6e", border: "1px solid #0e9f6e" }}>
                                                    {testing ? "Sending…" : "Send test"}
                                                </button>
                                            </div>
                                            <small style={{ color: "#64748b" }}>Goes only to the customer account with this number (for example your own), so you can check it on a phone.</small>
                                        </div>
                                        <button type="submit" disabled={imageUploading || uploadSpinner || testing}>Send to all customers</button>
                                    </form>
                                </div>
                            </>
                        )}
                    </div>
                </div>
            </div>
        </>
    );
}

export default UpdatePrice;
