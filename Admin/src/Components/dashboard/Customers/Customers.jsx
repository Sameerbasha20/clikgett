import React, { useState, useEffect, useMemo } from "react";
import TopNav from "../../Navbar/topNav";
import SideNav from "../../Navbar/sideNav";
import dashboardclasses from "../dashboard.module.css";
import "bootstrap/dist/css/bootstrap.min.css";
import "react-bootstrap-table-next/dist/react-bootstrap-table2.css";
import "react-bootstrap-table2-paginator/dist/react-bootstrap-table2-paginator.min.css";
import BootstrapTable from "react-bootstrap-table-next";
import paginationFactory from "react-bootstrap-table2-paginator";
import { GrFormView } from "react-icons/gr";
import { MdDelete } from "react-icons/md";
import "../../../App.css";
import { Services } from "../../../Services";
import { toast } from "react-toastify";
import ScaleLoader from "react-spinners/ScaleLoader";
import { css } from "@emotion/react";
import { useNavigate } from "react-router-dom";
import Moment from "react-moment";

function Warehouse() {
    const Navigate = useNavigate();
    const override = css`
        display: block;
        margin: 0 auto;
        border-color: red;
    `;
    const token = { Authorization: `token ${sessionStorage.getItem("token")}` };
    let [loading, setLoading] = useState(true);
    const [users, setUsers] = useState([]);
    const [exportT, setExport] = useState();
    const [searchusers, setSearchusers] = useState([]);
    const [searchText, setSearchText] = useState("");
    const [signupMonth, setSignupMonth] = useState("all");
    const [sortBy, setSortBy] = useState("newest");
    const [selected, setSelected] = useState([]);
    const headerstyles = {
        color: "#707275",
        fontWeight: 700,
        fontSize: "0.8rem",
    };

    const getusers = () => {
        Services.getUsers("GET", null, token)
            .then((res) => {
                setLoading(false);
                console.log(res);
                if (res.status === 1) {
                    setUsers(res.Users);
                    setSearchusers(res.Users);
                    setExport(res?.url);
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
                // alert(err);
                alert("something went wrong please try again");
                console.log(err);
            });
    };
    useEffect(() => {
        getusers();
        // eslint-disable-next-line
    }, []);
    const DeleteHandler = (e) => {
        if (window.confirm("are you sure you want to delete ")) {
            Services.DeleteUser(
                "DELETE",
                null,
                token,
                e.currentTarget.getAttribute("id")
            )
                .then((res) => {
                    if (res.Status === 1) {
                        getusers();
                        toast.success(`${res.Message}`, {
                            position: "top-center",
                            autoClose: 1000,
                            hideProgressBar: true,
                            closeOnClick: true,
                            pauseOnHover: true,
                            draggable: true,
                            progress: undefined,
                        });
                    } else if (res.Status === 0) {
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
                    // alert(err);
                    alert("something went wrong please try again");
                    console.log(err);
                });
        }
    };
    const viewuserdetails = (e) => {
        let amount = e.currentTarget.getAttribute("amount");
        localStorage.setItem("amount", amount);
        Navigate(
            `/customers/transactions/${e.currentTarget.getAttribute("id")}`
        );
    };
    const ActionFormatter = (cell, cellcontent) => {
        return (
            <div>
                <button
                    style={{
                        color: "white",
                        backgroundColor: "green",
                        borderRadius: "10px",
                        height: "2.5rem",
                        padding: "0 0.5rem",
                        border: "none",
                    }}
                    id={cellcontent.UserID}
                    amount={cellcontent?.WalletAmount}
                    onClick={viewuserdetails}>
                    Add Transaction
                </button>
                {/*    <button onClick={DeleteHandler} id={cellcontent.userId}>
                    <MdDelete size={18} />
                </button> */}
            </div>
        );
    };
    // const Idformatter = (cell, cellcontent) => {
    //     return (
    //         <div>
    //             <p className={dashboardclasses["idformatter"]}>{cell}</p>
    //         </div>
    //     );
    // };
    const radioformatter = (cell, cellcontent) => {
        // console.log(typeof cellcontent.userStatus);
        return (
            <div className="table-checkbox">
                <label className={dashboardclasses["switch"]}>
                    <input
                        onClick={clickHandler}
                        id={cellcontent.userId}
                        status={cellcontent.userStatus}
                        type="checkbox"
                        defaultChecked={
                            cellcontent.userStatus === 1 ? true : false
                        }
                    />
                    <span
                        className={`${dashboardclasses["slider"]} ${dashboardclasses["round"]}`}></span>
                </label>
            </div>
        );
    };
    const clickHandler = (e) => {
        const userid = e.currentTarget.getAttribute("id");
        let status =
            e.currentTarget.getAttribute("status") === String(1) ? 2 : 1;
        const updatedbody = JSON.stringify({ userStatus: status });
        Services.updateuser("PUT", updatedbody, token, userid)
            .then((res) => {
                console.log(res);
                if (res.Status === 1) {
                    getusers();
                    toast.success(`${res.Message}`, {
                        position: "top-center",
                        autoClose: 1000,
                        hideProgressBar: true,
                        closeOnClick: true,
                        pauseOnHover: true,
                        draggable: true,
                        progress: undefined,
                    });
                } else if (res.Status === 0) {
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
                // alert(err);
                alert("something went wrong please try again");
                console.log(err);
            });
    };
    const columns = [
        {
            dataField: "FirstName",
            text: "NAME",
            sort: false,
            // The name opens the full customer profile (orders, addresses, carts, wallet, requests).
            formatter: (cell, row) => (
                <button
                    type="button"
                    onClick={() => Navigate(`/customers/${row.UserID}`)}
                    title="Open customer profile"
                    style={{ background: "none", border: "none", padding: 0, color: "#15803d", fontWeight: 700, textAlign: "left", cursor: "pointer", textDecoration: "underline", textUnderlineOffset: 3 }}>
                    {`${row.FirstName || ""} ${row.LastName && row.LastName !== "NA" ? row.LastName : ""}`.trim() || `Customer #${row.UserID}`}
                </button>
            ),
            headerStyle: (colum, colIndex) => {
                return { ...headerstyles };
            },
        },
        // {
        //     dataField: "shopName",
        //     text: "SHOP NAME",
        //     sort: false,
        //     headerStyle: (colum, colIndex) => {
        //         return { ...headerstyles };
        //     },
        // },
        {
            dataField: "EmailID",
            text: "EMAIL",
            sort: false,

            headerStyle: (colum, colIndex) => {
                return { width: "300px", ...headerstyles };
            },
        },

        {
            dataField: "MobileNumber",
            text: "PHONE",
            sort: false,
            headerStyle: (colum, colIndex) => {
                return { ...headerstyles };
            },
        },
        {
            dataField: "WhatsAppConsent",
            text: "WHATSAPP",
            sort: false,
            // Asked once after sign-up in the app: yes, no, or not asked yet.
            formatter: (col) => (col === 1
                ? <span style={{ color: "#047857", fontWeight: 700 }}>Yes</span>
                : col === 0 ? <span style={{ color: "#b91c1c" }}>No</span> : <span style={{ color: "#94a3b8" }}>Not asked</span>),
            headerStyle: (colum, colIndex) => {
                return { ...headerstyles };
            },
        },
        /*  {
            dataField: "userType",
            text: "USER TYPE",
            sort: false,
            headerStyle: (colum, colIndex) => {
                return { ...headerstyles };
            },
        }, */
        {
            dataField: "WalletAmount",
            text: "WALLET BALANCE",
            sort: false,
            headerStyle: (colum, colIndex) => {
                return { ...headerstyles };
            },
        },
        {
            dataField: "CreatedAt",
            text: "REGISTERED ON",
            sort: false,
            formatter: (cell) => {
                return (
                    <p>
                        <Moment format="DD-MM-YYYY">{cell}</Moment>
                    </p>
                );
            },
            headerStyle: (colum, colIndex) => {
                return { ...headerstyles };
            },
        },
        {
            dataField: "ACTIONS",
            text: "ACTIONS",
            sort: false,
            formatter: ActionFormatter,
            headerStyle: (colum, colIndex) => {
                return { ...headerstyles, width: "200px" };
            },
        },
    ];
    const pagination = paginationFactory({
        page: 1,
        sizePerPage: 8,
        lastPageText: ">>",
        firstPageText: "<<",
        nextPageText: ">",
        prePageText: "<",
        hideSizePerPage: true,
        showTotal: true,
        alwaysShowAllBtns: true,
        onPageChange: function (page, sizePerPage) {
            console.log("page", page);
            console.log("sizePerPage", sizePerPage);
        },
        onSizePerPageChange: function (page, sizePerPage) {
            console.log("page", page);
            console.log("sizePerPage", sizePerPage);
        },
    });
    // Sort by (next to "Signed up"): the list is sorted here, not by the table.
    const fullName = (u) => `${u.FirstName || ""} ${u.LastName || ""}`.trim().toLowerCase();
    const SORTS = {
        newest: { label: "Newest first", fn: (a, b) => new Date(b.CreatedAt || 0) - new Date(a.CreatedAt || 0) },
        oldest: { label: "Oldest first", fn: (a, b) => new Date(a.CreatedAt || 0) - new Date(b.CreatedAt || 0) },
        az: { label: "Name A to Z", fn: (a, b) => fullName(a).localeCompare(fullName(b)) },
        za: { label: "Name Z to A", fn: (a, b) => fullName(b).localeCompare(fullName(a)) },
    };
    // Sign-up month of a customer, e.g. "2026-10" (in the browser's time, IST on store PCs).
    const monthOf = (date) => {
        const d = new Date(date);
        return isNaN(d) ? "" : `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
    };
    const monthLabel = (key) => new Date(`${key}-01T00:00:00`).toLocaleString("en-IN", { month: "long", year: "numeric" });
    const signupMonths = useMemo(() => {
        const counts = {};
        users.forEach((u) => {
            const m = monthOf(u.CreatedAt);
            if (m) counts[m] = (counts[m] || 0) + 1;
        });
        return Object.keys(counts).sort().reverse().map((m) => ({ key: m, count: counts[m] }));
    }, [users]);
    useEffect(() => {
        const text = searchText.toLowerCase();
        setSearchusers(users.filter((item) =>
            (signupMonth === "all" || monthOf(item.CreatedAt) === signupMonth) &&
            (!text ||
                String(item.FirstName || "").toLowerCase().includes(text) ||
                String(item.EmailID || "").toLowerCase().includes(text) ||
                String(item.MobileNumber || "").toLowerCase().includes(text))).sort(SORTS[sortBy].fn));
    }, [users, searchText, signupMonth, sortBy]);

    // Ticked customers (kept across pages); "Select all" takes everyone in the current list.
    const allSelected = searchusers.length > 0 && searchusers.every((u) => selected.includes(u.UserID));
    const selectRow = {
        mode: "checkbox",
        clickToSelect: false,
        selected,
        onSelect: (row, isSelect) => setSelected((list) => (isSelect ? [...list, row.UserID] : list.filter((id) => id !== row.UserID))),
        onSelectAll: (isSelect, rows) => {
            const ids = rows.map((r) => r.UserID);
            setSelected((list) => (isSelect ? [...new Set([...list, ...ids])] : list.filter((id) => !ids.includes(id))));
        },
    };
    const exportSelected = () => {
        const chosen = users.filter((u) => selected.includes(u.UserID));
        const cell = (v) => `"${String(v === null || v === undefined ? "" : v).replace(/"/g, '""')}"`;
        const lines = [["Name", "Email", "Phone", "ClikGett Cash", "Registered on"].join(",")].concat(chosen.map((u) => [
            `${u.FirstName || ""} ${u.LastName || ""}`.trim(), u.EmailID, u.MobileNumber, u.WalletAmount,
            u.CreatedAt ? new Date(u.CreatedAt).toLocaleDateString("en-IN") : "",
        ].map(cell).join(",")));
        const url = URL.createObjectURL(new Blob([lines.join("\n")], { type: "text/csv" }));
        const a = document.createElement("a");
        a.href = url;
        a.download = `customers-selected-${chosen.length}.csv`;
        a.click();
        URL.revokeObjectURL(url);
    };
    const searchHandler = (e) => setSearchText(e.target.value);
    return (
        <>
            <div className={dashboardclasses["dashboard-wrapper"]}>
                <div className={dashboardclasses["dashboard-leftside"]}>
                    <SideNav isactive="customers" />
                </div>
                <div className={dashboardclasses["dashboard-rightside"]}>
                    <TopNav />

                    <div className={dashboardclasses.CategoryWrapper}>
                        <h3>Customers</h3>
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
                                        dashboardclasses["category-form-two"]
                                    }>
                                    <input
                                        type={"text"}
                                        placeholder="Search by Name/email/phone"
                                        onChange={searchHandler}
                                    />
                                    <select
                                        aria-label="Signed up in"
                                        value={signupMonth}
                                        onChange={(e) => setSignupMonth(e.target.value)}
                                        style={{ padding: "6px 8px", border: "1px solid #cbd5e1", borderRadius: "6px", marginLeft: "8px" }}
                                    >
                                        <option value="all">Signed up: all months</option>
                                        {signupMonths.map((m) => (
                                            <option key={m.key} value={m.key}>{monthLabel(m.key)} ({m.count})</option>
                                        ))}
                                    </select>
                                    <select
                                        aria-label="Sort by"
                                        value={sortBy}
                                        onChange={(e) => setSortBy(e.target.value)}
                                        style={{ padding: "6px 8px", border: "1px solid #cbd5e1", borderRadius: "6px", marginLeft: "8px" }}
                                    >
                                        {Object.entries(SORTS).map(([key, s]) => (
                                            <option key={key} value={key}>Sort: {s.label}</option>
                                        ))}
                                    </select>
                                    <button
                                        onClick={() =>
                                            window.open(exportT, "_blank")
                                        }>
                                        Export
                                    </button>
                                </div>
                                <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "10px", margin: "6px 0" }}>
                                    <span style={{ fontSize: "0.85rem", color: "#64748b" }}>
                                        {signupMonth === "all"
                                            ? `${searchusers.length} customers · ${SORTS[sortBy].label.toLowerCase()}`
                                            : `${searchusers.length} customers signed up in ${monthLabel(signupMonth)} · ${SORTS[sortBy].label.toLowerCase()}`}
                                    </span>
                                    <button
                                        type="button"
                                        className="btn btn-sm btn-outline-primary"
                                        onClick={() => setSelected(allSelected ? [] : searchusers.map((u) => u.UserID))}
                                    >
                                        {allSelected ? "Unselect all" : `Select all (${searchusers.length})`}
                                    </button>
                                    {selected.length > 0 && (
                                        <>
                                            <span style={{ fontSize: "0.85rem", fontWeight: 600 }}>{selected.length} selected</span>
                                            <button type="button" className="btn btn-sm btn-primary" onClick={exportSelected}>
                                                Export selected
                                            </button>
                                            <button type="button" className="btn btn-sm btn-link" onClick={() => setSelected([])}>
                                                Clear
                                            </button>
                                        </>
                                    )}
                                </div>
                                <div className="category-table">
                                    <BootstrapTable
                                        bootstrap4
                                        keyField="UserID"
                                        data={searchusers}
                                        columns={columns}
                                        selectRow={selectRow}
                                        pagination={pagination}
                                        wrapperClasses="table-responsive"
                                    />
                                </div>
                            </>
                        )}
                    </div>
                </div>
            </div>
        </>
    );
}

export default Warehouse;
