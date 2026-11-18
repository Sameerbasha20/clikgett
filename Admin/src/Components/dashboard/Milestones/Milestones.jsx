import React, { useState, useEffect } from "react";
import TopNav from "../../Navbar/topNav";
import SideNav from "../../Navbar/sideNav";
import dashboardclasses from "../dashboard.module.css";
import "bootstrap/dist/css/bootstrap.min.css";
import { FaAward, FaPlus, FaRegEdit } from "react-icons/fa";
import { MdDelete } from "react-icons/md";
import { Services } from "../../../Services";
import { toast } from "react-toastify";
import ScaleLoader from "react-spinners/ScaleLoader";
import { useNavigate } from "react-router-dom";
import usePagedList from "../usePagedList";

function Milestones() {
    const navigate = useNavigate();
    const [rewardsList, setRewardsList] = useState([]);
    const paged = usePagedList(rewardsList);
    const [userProgress, setUserProgress] = useState([]);
    const [loading, setLoading] = useState(true);
    const [modalOpen, setModalOpen] = useState(false);

    // Form State
    const [rewardId, setRewardId] = useState(null);
    const [rewardName, setRewardName] = useState("");
    const [triggerValue, setTriggerValue] = useState("");
    const [rewardValue, setRewardValue] = useState("");
    const [description, setDescription] = useState("");
    const [status, setStatus] = useState(1);

    const token = { Authorization: `token ${sessionStorage.getItem("token")}` };

    const loadData = () => {
        setLoading(true);
        Promise.all([
            Services.getAllRewards("GET", null, token),
            Services.getMilestoneProgress("GET", null, token)
        ])
            .then(([rewardsRes, progressRes]) => {
                setLoading(false);
                if (rewardsRes.Status === 1) {
                    setRewardsList(rewardsRes.Rewards || []);
                } else if (rewardsRes.Message === "Token expired") {
                    navigate("/");
                }
                if (progressRes.Status === 1) {
                    setUserProgress(progressRes.Progress || []);
                }
            })
            .catch((err) => {
                setLoading(false);
                console.error("Error loading milestones:", err);
            });
    };

    useEffect(() => {
        loadData();
    }, []);

    const resetForm = () => {
        setRewardId(null);
        setRewardName("");
        setTriggerValue("");
        setRewardValue("");
        setDescription("");
        setStatus(1);
    };

    const handleOpenEdit = (reward) => {
        setRewardId(reward.RewardID);
        setRewardName(reward.RewardName);
        setTriggerValue(reward.TriggerValue);
        setRewardValue(reward.RewardValue);
        setDescription(reward.Description || "");
        setStatus(reward.Status);
        setModalOpen(true);
    };

    const handleSaveReward = (e) => {
        e.preventDefault();
        if (!rewardName || triggerValue === "" || rewardValue === "") {
            toast.warning("Please fill all required fields");
            return;
        }

        const payload = {
            RewardID: rewardId,
            RewardName: rewardName,
            RewardType: "wallet_credit",
            TriggerType: "order_count",
            TriggerValue: parseFloat(triggerValue),
            RewardValue: parseFloat(rewardValue),
            Description: description,
            Status: status
        };

        const apiCall = rewardId
            ? Services.updateMilestone("POST", JSON.stringify(payload), token)
            : Services.createMilestone("POST", JSON.stringify(payload), token);

        apiCall.then((res) => {
            if (res.Status === 1) {
                toast.success(rewardId ? "Milestone updated!" : "Milestone created!");
                setModalOpen(false);
                resetForm();
                loadData();
            } else {
                toast.error(res.Message || "Error saving milestone");
            }
        }).catch((err) => toast.error("Something went wrong"));
    };

    const handleDeleteReward = (id) => {
        if (window.confirm("Are you sure you want to delete this milestone reward?")) {
            Services.deleteMilestone("POST", JSON.stringify({ RewardID: id }), token)
                .then((res) => {
                    if (res.Status === 1) {
                        toast.success("Milestone deleted");
                        loadData();
                    } else {
                        toast.error(res.Message || "Failed to delete");
                    }
                });
        }
    };

    return (
        <div className={dashboardclasses["dashboard-wrapper"]}>
            <div className={dashboardclasses["dashboard-leftside"]}>
                <SideNav isactive="milestones" />
            </div>
            <div className={dashboardclasses["dashboard-rightside"]}>
                <TopNav />
                <div className={dashboardclasses.CategoryWrapper} style={{ padding: "20px" }}>
                    <div className="d-flex justify-content-between align-items-center mb-4">
                        <div>
                            <h3 style={{ fontWeight: "700", color: "#2c3e50" }}>Customer Milestone Rewards</h3>
                            <p className="text-muted mb-0">Configure automated order thresholds (10, 50, 100 orders) and customer incentives</p>
                        </div>
                        <button className="btn btn-primary d-flex align-items-center gap-2" onClick={() => { resetForm(); setModalOpen(true); }}>
                            <FaPlus /> Add Milestone Rule
                        </button>
                    </div>

                    {loading ? (
                        <div className="text-center py-5">
                            <ScaleLoader color="#2680eb" loading={true} />
                        </div>
                    ) : (
                        <>
                            {/* How milestones work (the old Bronze/Silver/Gold cards were fixed examples, not real settings) */}
                            <div className="alert alert-success d-flex gap-3 align-items-start mb-4" role="note">
                                <FaAward className="fs-3 flex-shrink-0 mt-1" />
                                <div>
                                    <strong>How milestone rewards work</strong>
                                    <ul className="mb-0 mt-1 ps-3" style={{ fontSize: "0.9rem" }}>
                                        <li>When a customer's delivered orders reach a milestone, the ClikGett Cash is added to their wallet automatically and they get a notification.</li>
                                        <li>Each milestone is paid once per customer. Customers already past a milestone are paid on their next delivered order.</li>
                                        <li>Active milestones show in the customer app (e.g. "4 orders to Silver Saver"). With no active milestones, the app hides the milestone card.</li>
                                    </ul>
                                </div>
                            </div>

                            {/* Active Rules Table */}
                            <div className="bg-white rounded shadow-sm p-3 mb-4">
                                <h5 style={{ fontWeight: 600 }} className="mb-3">Configured Milestone Rules</h5>
                                <div className="table-responsive">
                                    <table className="table table-hover align-middle">
                                        <thead className="table-light">
                                            <tr>
                                                <th>ID</th>
                                                <th>Milestone Name</th>
                                                <th>Trigger</th>
                                                <th>Reward</th>
                                                <th>Description</th>
                                                <th>Status</th>
                                                <th>Actions</th>
                                            </tr>
                                        </thead>
                                        <tbody>
                                            {rewardsList.length === 0 ? (
                                                <tr>
                                                    <td colSpan="7" className="text-center py-4 text-muted">
                                                        No milestones yet. Customers see no milestone card until you add one.
                                                    </td>
                                                </tr>
                                            ) : (
                                                paged.rows.map((r) => (
                                                    <tr key={r.RewardID}>
                                                        <td><strong>#{r.RewardID}</strong></td>
                                                        <td><strong>{r.RewardName}</strong></td>
                                                        <td>
                                                            <span className="badge bg-light text-dark border">
                                                                {r.TriggerType === 'order_count' ? `${r.TriggerValue} Orders` : `${r.TriggerType}: ${r.TriggerValue}`}
                                                            </span>
                                                        </td>
                                                        <td>
                                                            <span className="badge bg-success">
                                                                {r.RewardType === "wallet_credit"
                                                                    ? `₹${Number(r.RewardValue)} ClikGett Cash`
                                                                    : `${r.RewardType}: ${r.RewardValue} (not paid; edit and save to switch to ClikGett Cash)`}
                                                            </span>
                                                        </td>
                                                        <td><small className="text-muted">{r.Description || "N/A"}</small></td>
                                                        <td>
                                                            {r.Status === 1 ? (
                                                                <span className="badge bg-success">Active</span>
                                                            ) : (
                                                                <span className="badge bg-secondary">Disabled</span>
                                                            )}
                                                        </td>
                                                        <td>
                                                            <div className="d-flex gap-2">
                                                                <button 
                                                                    className="btn btn-sm btn-outline-primary"
                                                                    onClick={() => handleOpenEdit(r)}
                                                                >
                                                                    <FaRegEdit />
                                                                </button>
                                                                <button 
                                                                    className="btn btn-sm btn-outline-danger"
                                                                    onClick={() => handleDeleteReward(r.RewardID)}
                                                                >
                                                                    <MdDelete />
                                                                </button>
                                                            </div>
                                                        </td>
                                                    </tr>
                                                ))
                                            )}
                                        </tbody>
                                    </table>
                                    {paged.pager}
                                </div>
                            </div>

                            {/* Customers who have been paid a milestone reward */}
                            <div className="bg-white rounded shadow-sm p-3 mb-4">
                                <h5 style={{ fontWeight: 600 }} className="mb-3">Recent milestone payouts</h5>
                                {userProgress.length === 0 ? (
                                    <p className="text-muted mb-0">No milestone rewards have been paid yet.</p>
                                ) : (
                                    <div className="table-responsive">
                                        <table className="table table-sm align-middle mb-0">
                                            <thead className="table-light">
                                                <tr>
                                                    <th>Customer</th>
                                                    <th>Milestone</th>
                                                    <th>Reward</th>
                                                    <th>Paid on</th>
                                                </tr>
                                            </thead>
                                            <tbody>
                                                {userProgress.slice(0, 50).map((p) => (
                                                    <tr key={p.UserRewardID}>
                                                        <td>
                                                            {[p.FirstName, p.LastName].filter((x) => x && x !== "NA").join(" ") || `Customer #${p.UserID}`}
                                                            {p.MobileNumber && <small className="text-muted d-block">{p.MobileNumber}</small>}
                                                        </td>
                                                        <td>{p.RewardName || `#${p.RewardID}`}{p.TriggerValue ? ` (${p.TriggerValue} orders)` : ""}</td>
                                                        <td>{p.RewardValue ? `₹${Number(p.RewardValue)}` : "-"}</td>
                                                        <td>{p.ClaimedAt || p.CompletedAt ? new Date(p.ClaimedAt || p.CompletedAt).toLocaleString("en-IN") : "-"}</td>
                                                    </tr>
                                                ))}
                                            </tbody>
                                        </table>
                                    </div>
                                )}
                            </div>
                        </>
                    )}
                </div>
            </div>

            {/* Create / Edit Modal */}
            {modalOpen && (
                <div className="modal show d-block" tabIndex="-1" style={{ backgroundColor: "rgba(0,0,0,0.5)" }}>
                    <div className="modal-dialog">
                        <div className="modal-content">
                            <div className="modal-header">
                                <h5 className="modal-title">{rewardId ? "Edit Milestone Rule" : "Create Milestone Rule"}</h5>
                                <button type="button" className="btn-close" onClick={() => setModalOpen(false)}></button>
                            </div>
                            <form onSubmit={handleSaveReward}>
                                <div className="modal-body">
                                    <div className="mb-3">
                                        <label className="form-label">Milestone Name *</label>
                                        <input 
                                            type="text" 
                                            className="form-control" 
                                            required 
                                            value={rewardName} 
                                            onChange={(e) => setRewardName(e.target.value)} 
                                            placeholder="e.g. 10th Order Bonus"
                                        />
                                    </div>
                                    <div className="mb-3">
                                        <label className="form-label">Delivered orders needed *</label>
                                        <input
                                            type="number"
                                            min="1"
                                            step="1"
                                            className="form-control"
                                            required
                                            value={triggerValue}
                                            onChange={(e) => setTriggerValue(e.target.value)}
                                            placeholder="e.g. 10"
                                        />
                                        <small className="text-muted">Counted from the customer's delivered orders.</small>
                                    </div>
                                    <div className="mb-3">
                                        <label className="form-label">ClikGett Cash reward (₹) *</label>
                                        <input
                                            type="number"
                                            min="1"
                                            max="5000"
                                            step="0.01"
                                            className="form-control"
                                            required
                                            value={rewardValue}
                                            onChange={(e) => setRewardValue(e.target.value)}
                                            placeholder="e.g. 100"
                                        />
                                        <small className="text-muted">Added to the customer's wallet once, when they reach the milestone. Up to ₹5000.</small>
                                    </div>
                                    <div className="mb-3">
                                        <label className="form-label">Description</label>
                                        <textarea 
                                            className="form-control" 
                                            rows="2" 
                                            value={description} 
                                            onChange={(e) => setDescription(e.target.value)} 
                                            placeholder="Customer-facing description of the reward"
                                        ></textarea>
                                    </div>
                                    <div className="mb-3 form-check form-switch">
                                        <input 
                                            className="form-check-input" 
                                            type="checkbox" 
                                            checked={status === 1} 
                                            onChange={(e) => setStatus(e.target.checked ? 1 : 0)} 
                                            id="statusSwitch"
                                        />
                                        <label className="form-check-label" htmlFor="statusSwitch">Active Status</label>
                                    </div>
                                </div>
                                <div className="modal-footer">
                                    <button type="button" className="btn btn-secondary" onClick={() => setModalOpen(false)}>Cancel</button>
                                    <button type="submit" className="btn btn-primary">Save Milestone</button>
                                </div>
                            </form>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}

export default Milestones;
