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
        formState: { errors },
    } = useForm();

    let [loading, setLoading] = useState(true);
    let [uploadSpinner, setUploadSpinner] = useState(false);
    const token = { Authorization: `token ${sessionStorage.getItem("token")}` };

    // Optional picture: JPG, PNG, WebP or an animated GIF.
    const [imageUrl, setImageUrl] = useState("");
    const [imageName, setImageName] = useState("");
    const [imageUploading, setImageUploading] = useState(false);
    const MAX_IMAGE_MB = 2;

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

    const onSubmit = (data) => {
        if (imageUploading) {
            toast.info("Please wait for the picture to finish uploading");
            return;
        }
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
                                                {...register("Title", {
                                                    required:
                                                        "Please enter Title",
                                                })}
                                            />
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
                                                    required:
                                                        "Please enter message",
                                                })}></textarea>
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
                                                JPG, PNG, WebP or animated GIF, up to {MAX_IMAGE_MB} MB. A wide picture (2:1) looks best.
                                                GIFs animate in the app's notification list and on iPhone; Android shows the first frame.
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
                                        <button type="submit" disabled={imageUploading}>Send</button>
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
