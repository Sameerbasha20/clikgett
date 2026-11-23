import React, { useEffect, useState } from "react";
import dashboardclasses from "../dashboard.module.css";
import { IoClose } from "react-icons/io5";
import { useForm } from "react-hook-form";
import { Services } from "../../../Services";
import { toast } from "react-toastify";
import { useNavigate } from "react-router-dom";

// 'YYYY-MM-DD' for a real expiry date; "" for none (the DB keeps 0000-00-00 / 1899 placeholders).
const expiryInput = (v) => {
    if (!v) return "";
    const m = /^(\d{4}-\d{2}-\d{2})/.exec(String(v));
    let day = m ? m[1] : "";
    if (!day) {
        const d = new Date(v);
        if (isNaN(d)) return "";
        day = new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
    }
    return day < "1901-01-01" ? "" : day;
};
const todayIST = () => new Date(Date.now() + 330 * 60000).toISOString().slice(0, 10);
const noWheel = (e) => e.currentTarget.blur();

// Add / edit one pack (variant) of a product.
function AddVariant(props) {
    const Navigate = useNavigate();
    const token = { Authorization: `token ${sessionStorage.getItem("token")}` };
    const [saving, setSaving] = useState(false);
    const [savedExpiry, setSavedExpiry] = useState("");
    const {
        register,
        handleSubmit,
        reset,
        watch,
        formState: { errors },
    } = useForm({ defaultValues: { metrictype: "gms", status: "1", AvailableQty: 0, NoExpiry: true } });
    const noExpiry = watch("NoExpiry");

    useEffect(() => {
        if (!props.editable) return;
        Services.getProductsByProductId("GET", null, token, props.prodid)
            .then((res) => {
                if (res?.Status === 1) {
                    const v = (res.Products.ProductVariants || []).find((item) => String(item.VariantID) === String(props.id));
                    if (!v) { toast.error("Pack not found"); return; }
                    const expiry = expiryInput(v.ExpiryDate);
                    setSavedExpiry(expiry);
                    reset({
                        metrictype: v.metrictype,
                        metricvalue: v.metricvalue,
                        Price: v.Price,
                        OfferPrice: v.OfferPrice,
                        Buy2Price: v.Buy2Price ?? "",
                        AvailableQty: v.AvailableQty,
                        maxQty: v.maxQty ?? "",
                        ShelfLife: v.ShelfLife || "",
                        ExpiryDate: expiry,
                        NoExpiry: !expiry,
                        status: String(v.status === 1 ? 1 : 0),
                    });
                } else {
                    toast.error(res?.Message || "Could not load the pack");
                    if (res?.Message === "Token expired") Navigate("/");
                }
            })
            .catch(() => toast.error("Could not load the pack"));
        // eslint-disable-next-line
    }, []);

    const close = (e) => {
        if (e) e.stopPropagation();
        props.setmodal(false);
        props.setEditable(false);
    };

    const onSubmit = (data) => {
        const price = parseFloat(data.Price);
        const offer = parseFloat(data.OfferPrice);
        if (offer > price) { toast.error("Offer price cannot be more than the price (MRP)"); return; }
        const expiry = data.NoExpiry ? "" : data.ExpiryDate;
        if (!data.NoExpiry && !expiry) { toast.error("Pick an expiry date or tick \"No expiry\""); return; }
        if (expiry && expiry !== savedExpiry && expiry < todayIST()) { toast.error("Expiry date cannot be in the past"); return; }

        const body = {
            ProductID: props.prodid,
            metrictype: data.metrictype.trim(),
            metricvalue: data.metricvalue,
            Price: price,
            OfferPrice: offer,
            AvailableQty: parseInt(data.AvailableQty, 10) || 0,
            ShelfLife: (data.ShelfLife || "").trim(),
            Buy2Price: data.Buy2Price === "" || data.Buy2Price === undefined ? "" : parseFloat(data.Buy2Price),
            ...(data.maxQty !== "" && data.maxQty !== undefined && data.maxQty !== null ? { maxQty: parseInt(data.maxQty, 10) } : {}),
            ...(expiry ? { ExpiryDate: expiry } : (props.editable && savedExpiry ? { ClearExpiry: true } : {})),
            ...(props.editable ? { status: parseInt(data.status, 10) === 1 ? 1 : 0 } : {}),
        };
        setSaving(true);
        const call = props.editable
            ? Services.updateProductVarient("PUT", JSON.stringify(body), token, props.id)
            : Services.addVarient("POST", JSON.stringify(body), token);
        call.then((res) => {
            setSaving(false);
            if (res.Status === 1) {
                toast.success(res.Message || "Saved");
                props.setmodal(false);
                props.setEditable(false);
                props.getCategories();
            } else {
                toast.error(res.Message || "Could not save the pack");
                if (res.Message === "Token expired") Navigate("/");
            }
        }).catch(() => { setSaving(false); toast.error("Could not save the pack"); });
    };

    const field = (name, label, input, hint) => (
        <div className={dashboardclasses["item-image-upload"]}>
            <label htmlFor={name}>{label}</label>
            <div className={dashboardclasses["select"]}>
                {input}
                {hint && <small className={dashboardclasses["field-hint"]}>{hint}</small>}
                {errors?.[name] && <p className={dashboardclasses["error"]}>{errors[name].message}</p>}
            </div>
        </div>
    );

    return (
        <div className={dashboardclasses.modal} onClick={close}>
            <div className={dashboardclasses["modal-content"]} onClick={(e) => e.stopPropagation()}>
                <div className={dashboardclasses["modal-content-header"]}>
                    <div>
                        <h3>{props.editable ? "Edit pack" : "Add pack"}</h3>
                        <p>Size, prices and stock of one pack of this product.</p>
                    </div>
                    <button type="button" className={dashboardclasses["close-btn"]} onClick={close} aria-label="Close">
                        <IoClose size={22} />
                    </button>
                </div>
                <form className={dashboardclasses["add-items"]} onSubmit={handleSubmit(onSubmit)} autoComplete="off">
                    <div className={dashboardclasses["form-row-2"]}>
                        {field("metricvalue", "Pack size *",
                            <input id="metricvalue" type="number" step="0.001" min="0" onWheel={noWheel}
                                {...register("metricvalue", { required: "Enter the pack size" })} />)}
                        {field("metrictype", "Unit *",
                            <input id="metrictype" list="pack-units" placeholder="gms, kg, ml, pcs"
                                {...register("metrictype", { required: "Enter the unit" })} />)}
                    </div>
                    <datalist id="pack-units">
                        {["gms", "kg", "ml", "ltr", "pcs", "pack"].map((u) => <option key={u} value={u} />)}
                    </datalist>
                    <div className={dashboardclasses["form-row-2"]}>
                        {field("Price", "Price (MRP) ₹ *",
                            <input id="Price" type="number" step="0.01" min="0.01" onWheel={noWheel}
                                {...register("Price", { required: "Enter the price" })} />)}
                        {field("OfferPrice", "Offer price ₹ *",
                            <input id="OfferPrice" type="number" step="0.01" min="0.01" onWheel={noWheel}
                                {...register("OfferPrice", { required: "Enter the offer price" })} />,
                            "What the customer pays.")}
                    </div>
                    <div className={dashboardclasses["form-row-2"]}>
                        {field("AvailableQty", "In stock *",
                            <input id="AvailableQty" type="number" min="0" onWheel={noWheel}
                                {...register("AvailableQty", { required: "Enter the stock" })} />)}
                        {field("maxQty", "Max per order",
                            <input id="maxQty" type="number" min="1" onWheel={noWheel} placeholder="No limit"
                                {...register("maxQty")} />)}
                    </div>
                    {field("Buy2Price", "Buy 2 price ₹",
                        <input id="Buy2Price" type="number" step="0.01" min="0" onWheel={noWheel}
                            placeholder="Optional: price each when 2 are bought" {...register("Buy2Price")} />)}
                    <div className={dashboardclasses["form-row-2"]}>
                        {field("ExpiryDate", "Expiry date",
                            <>
                                <input id="ExpiryDate" type="date" disabled={noExpiry} {...register("ExpiryDate")} />
                                <label className={dashboardclasses["inline-check"]}>
                                    <input type="checkbox" {...register("NoExpiry")} /> No expiry
                                </label>
                            </>)}
                        {field("ShelfLife", "Shelf life",
                            <input id="ShelfLife" type="text" maxLength={40} placeholder="Optional, e.g. 6 months"
                                {...register("ShelfLife")} />)}
                    </div>
                    {props.editable && field("status", "Status",
                        <select id="status" {...register("status")}>
                            <option value="1">Active (customers can buy it)</option>
                            <option value="0">Inactive (hidden from customers)</option>
                        </select>)}
                    <div className={dashboardclasses["add-btn"]}>
                        <button type="button" onClick={close} disabled={saving}>Cancel</button>
                        <button type="submit" className={dashboardclasses["add-category-btn"]} disabled={saving}>
                            {saving ? "Saving..." : props.editable ? "Save changes" : "Add pack"}
                        </button>
                    </div>
                </form>
            </div>
        </div>
    );
}

export default AddVariant;
