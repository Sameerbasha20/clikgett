import React, { useEffect, useState } from "react";
import LoginClasses from "./login.module.css";
import LoginLogo from "../../Assets/login/login-office.jpeg";
import { useForm } from "react-hook-form";
import { useNavigate } from "react-router-dom";
import { Services } from "../../Services";
import { toast } from "react-toastify";
import { QRCodeSVG } from "qrcode.react";
import { FaShieldAlt, FaKey, FaArrowLeft, FaCheckCircle, FaExclamationTriangle, FaMobileAlt, FaSms } from "react-icons/fa";

const methodTabStyle = (active) => ({
    flex: 1,
    padding: "0.5rem",
    border: "none",
    borderRadius: "6px",
    backgroundColor: active ? "#ffffff" : "transparent",
    color: active ? "#0e9f6e" : "#6b7280",
    boxShadow: active ? "0 1px 3px rgba(0,0,0,0.12)" : "none",
    cursor: "pointer",
    fontSize: "0.85rem",
    fontWeight: 600,
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    gap: "0.4rem",
});

function Login() {
    const Navigate = useNavigate();
    const {
        register,
        handleSubmit,
        formState: { errors },
    } = useForm();

    // 2FA state management
    const [is2FAStep, setIs2FAStep] = useState(false);
    const [twoFactorToken, setTwoFactorToken] = useState("");
    const [demoOtp, setDemoOtp] = useState("");
    const [isSetupMode, setIsSetupMode] = useState(false);
    const [setupSecret, setSetupSecret] = useState("");
    const [recoveryCodes, setRecoveryCodes] = useState([]);
    const [verificationCode, setVerificationCode] = useState("");
    const [useRecovery, setUseRecovery] = useState(false);
    const [recoveryCodeInput, setRecoveryCodeInput] = useState("");
    const [verifying, setVerifying] = useState(false);
    const [copiedSecret, setCopiedSecret] = useState(false);
    const [copiedCodes, setCopiedCodes] = useState(false);
    const [qrUri, setQrUri] = useState("");
    // SMS option: masked numbers that can receive a code, and the state of the last send
    const [smsNumbers, setSmsNumbers] = useState([]);
    const [useSms, setUseSms] = useState(false);
    const [smsSentTo, setSmsSentTo] = useState([]);
    const [smsCode, setSmsCode] = useState("");
    const [sendingSms, setSendingSms] = useState(false);
    const [resendIn, setResendIn] = useState(0);

    // First step: "password" (email or mobile + password, then 2FA) or "otp" (mobile + SMS code).
    const [loginMode, setLoginMode] = useState("password");
    const [otpMobile, setOtpMobile] = useState("");
    const [otpCode, setOtpCode] = useState("");
    const [otpSent, setOtpSent] = useState(false);
    const [otpDemo, setOtpDemo] = useState("");
    const [otpBusy, setOtpBusy] = useState(false);
    const [otpResendIn, setOtpResendIn] = useState(0);

    useEffect(() => {
        if (resendIn <= 0) return undefined;
        const timer = setTimeout(() => setResendIn(resendIn - 1), 1000);
        return () => clearTimeout(timer);
    }, [resendIn]);

    useEffect(() => {
        if (otpResendIn <= 0) return undefined;
        const timer = setTimeout(() => setOtpResendIn(otpResendIn - 1), 1000);
        return () => clearTimeout(timer);
    }, [otpResendIn]);

    const startSession = (res) => {
        sessionStorage.setItem("admindata", JSON.stringify(res.userDetails));
        sessionStorage.setItem("token", res.token);
        toast.success("Welcome to the Admin Portal.", { position: "top-center", autoClose: 1500 });
        Navigate("/dashboard");
    };

    const handleSendLoginOtp = () => {
        const mobile = otpMobile.replace(/\D/g, "").slice(-10);
        if (!/^[6-9]\d{9}$/.test(mobile)) {
            toast.error("Please enter your registered 10-digit mobile number");
            return;
        }
        setOtpBusy(true);
        Services.sendAdminLoginOtp({ MobileNumber: mobile })
            .then((res) => {
                setOtpBusy(false);
                if (res.Status === 1) {
                    setOtpSent(true);
                    setOtpDemo(res.demoOtp || "");
                    setOtpResendIn(res.resendAfterSeconds || 30);
                    toast.success(res.Message, { position: "top-center", autoClose: 3000 });
                } else {
                    toast.error(res.Message || "Could not send the login code");
                }
            })
            .catch(() => {
                setOtpBusy(false);
                toast.error("Error sending the login code. Please try again.");
            });
    };

    const handleVerifyLoginOtp = (e) => {
        e.preventDefault();
        if (!/^\d{6}$/.test(otpCode)) {
            toast.error("Please enter the 6-digit code");
            return;
        }
        setOtpBusy(true);
        Services.verifyAdminLoginOtp({ MobileNumber: otpMobile.replace(/\D/g, "").slice(-10), OTP: otpCode })
            .then((res) => {
                setOtpBusy(false);
                if (res.Status === 1 && res.token) {
                    startSession(res);
                } else {
                    toast.error(res.Message || "Login failed. Please try again.");
                }
            })
            .catch(() => {
                setOtpBusy(false);
                toast.error("Error verifying the code. Please try again.");
            });
    };

    const onSubmit = (data) => {
        const body = JSON.stringify(data);
        Services.login("POST", body)
            .then((response) => {
                console.log("Login primary response:", response);
                if (response.Status === 1) {
                    if (response.require2FA) {
                        // 2FA required - transition to 2FA challenge screen
                        setTwoFactorToken(response.twoFactorToken);
                        setDemoOtp(response.demoOtp || "");
                        setIsSetupMode(Boolean(response.isSetup));
                        setSetupSecret(response.secret || "");
                        setRecoveryCodes(response.recoveryCodes || []);
                        setQrUri(response.qrUri || "");
                        setSmsNumbers(response.smsNumbers || []);
                        setIs2FAStep(true);
                        toast.info("Please complete Two-Factor Authentication (2FA)", {
                            position: "top-center",
                            autoClose: 2500,
                        });
                    } else if (response.token) {
                        // Fallback if 2FA was already completed
                        sessionStorage.setItem("admindata", JSON.stringify(response?.userDetails));
                        sessionStorage.setItem("token", response?.token);
                        Navigate("/dashboard");
                    }
                } else if (response.Status === 0) {
                    toast.error(response.Message || "Login failed", {
                        position: "top-center",
                        autoClose: 2000,
                        hideProgressBar: true,
                    });
                }
            })
            .catch((err) => {
                console.error("Login error:", err);
                toast.error("Something went wrong, please try again");
            });
    };

    const handleSendSms = () => {
        setSendingSms(true);
        Services.send2FASms("POST", { twoFactorToken })
            .then((res) => {
                setSendingSms(false);
                if (res.Status === 1) {
                    // The server extends the 2FA session to match the SMS code's lifetime
                    setTwoFactorToken(res.twoFactorToken);
                    setSmsSentTo(res.sentTo || []);
                    setResendIn(res.resendAfterSeconds || 30);
                    toast.success(res.Message, { position: "top-center", autoClose: 2500 });
                } else {
                    toast.error(res.Message || "Could not send the SMS code");
                }
            })
            .catch((err) => {
                setSendingSms(false);
                console.error("2FA SMS error:", err);
                toast.error("Error sending SMS code. Please try again.");
            });
    };

    const handleVerify2FA = (e) => {
        e.preventDefault();
        const activeCode = useSms ? smsCode : verificationCode;
        if (!useRecovery && (!activeCode || activeCode.trim().length !== 6)) {
            toast.error("Please enter a valid 6-digit verification code");
            return;
        }
        if (useRecovery && !recoveryCodeInput.trim()) {
            toast.error("Please enter your emergency recovery code");
            return;
        }

        setVerifying(true);
        const payload = {
            twoFactorToken,
            code: !useRecovery && !useSms ? verificationCode.trim() : undefined,
            smsCode: !useRecovery && useSms ? smsCode.trim() : undefined,
            recoveryCode: useRecovery ? recoveryCodeInput.trim() : undefined,
        };

        Services.verify2FA("POST", payload)
            .then((res) => {
                setVerifying(false);
                if (res.Status === 1 && res.token) {
                    sessionStorage.setItem("admindata", JSON.stringify(res.userDetails));
                    sessionStorage.setItem("token", res.token);
                    toast.success("Authentication successful! Welcome to Admin Portal.", {
                        position: "top-center",
                        autoClose: 1500,
                    });
                    Navigate("/dashboard");
                } else {
                    toast.error(res.Message || "Verification failed. Please try again.");
                }
            })
            .catch((err) => {
                setVerifying(false);
                console.error("2FA verification error:", err);
                toast.error("Error verifying code. Please try again.");
            });
    };

    const handleCopySecret = () => {
        if (setupSecret) {
            navigator.clipboard.writeText(setupSecret);
            setCopiedSecret(true);
            setTimeout(() => setCopiedSecret(false), 2000);
            toast.success("Secret key copied to clipboard!");
        }
    };

    const handleCopyRecoveryCodes = () => {
        if (recoveryCodes && recoveryCodes.length > 0) {
            navigator.clipboard.writeText(recoveryCodes.join("\n"));
            setCopiedCodes(true);
            setTimeout(() => setCopiedCodes(false), 2000);
            toast.success("Recovery codes copied to clipboard!");
        }
    };

    const resetToLogin = () => {
        setIs2FAStep(false);
        setTwoFactorToken("");
        setDemoOtp("");
        setVerificationCode("");
        setRecoveryCodeInput("");
        setUseRecovery(false);
        setQrUri("");
        setSmsNumbers([]);
        setUseSms(false);
        setSmsSentTo([]);
        setSmsCode("");
        setResendIn(0);
    };

    return (
        <div className={LoginClasses["login-wrapper"]}>
            <div className={LoginClasses["login-subwrapper"]}>
                <img src={LoginLogo} alt="login-logo" />

                <div className={LoginClasses["login-form"]}>
                    {!is2FAStep ? (
                        <>
                            <h3>Admin Login</h3>
                            <div role="tablist" style={{ display: "flex", gap: "0.3rem", backgroundColor: "#f3f4f6", padding: "0.25rem", borderRadius: "8px", margin: "0 2.5rem 0.5rem" }}>
                                <button type="button" role="tab" aria-selected={loginMode === "password"} onClick={() => setLoginMode("password")} style={methodTabStyle(loginMode === "password")}>
                                    <FaKey size={12} /> Password
                                </button>
                                <button type="button" role="tab" aria-selected={loginMode === "otp"} onClick={() => setLoginMode("otp")} style={methodTabStyle(loginMode === "otp")}>
                                    <FaSms size={14} /> Login with OTP
                                </button>
                            </div>
                            {loginMode === "otp" ? (
                                <form onSubmit={handleVerifyLoginOtp}>
                                    <div className={LoginClasses["form-control"]}>
                                        <label htmlFor="otp-mobile">Registered Mobile Number</label>
                                        <input
                                            id="otp-mobile"
                                            type="tel"
                                            inputMode="numeric"
                                            autoComplete="tel-national"
                                            placeholder="98765 43210"
                                            value={otpMobile}
                                            disabled={otpSent}
                                            onChange={(e) => setOtpMobile(e.target.value.replace(/[^\d+\s]/g, "").slice(0, 14))}
                                        />
                                    </div>
                                    {otpSent && (
                                        <div className={LoginClasses["form-control"]}>
                                            <label htmlFor="otp-code">6-Digit Code</label>
                                            <input
                                                id="otp-code"
                                                type="text"
                                                inputMode="numeric"
                                                autoComplete="one-time-code"
                                                maxLength={6}
                                                autoFocus
                                                placeholder="123456"
                                                value={otpCode}
                                                onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, ""))}
                                                style={{ letterSpacing: "6px", textAlign: "center", fontWeight: 700 }}
                                            />
                                            {otpDemo && (
                                                <p style={{ fontSize: "0.8rem", color: "#92400e", margin: "0.3rem 0 0" }}>
                                                    Development demo code: <strong>{otpDemo}</strong>
                                                </p>
                                            )}
                                            <p style={{ fontSize: "0.78rem", color: "#6b7280", margin: "0.3rem 0 0" }}>
                                                The code is valid for 5 minutes.
                                            </p>
                                        </div>
                                    )}
                                    {otpSent ? (
                                        <input type="submit" value={otpBusy ? "Verifying..." : "Verify & Log In"} disabled={otpBusy} />
                                    ) : (
                                        <input type="button" value={otpBusy ? "Sending..." : "Send Code"} disabled={otpBusy} onClick={handleSendLoginOtp} />
                                    )}
                                    {otpSent && (
                                        <div style={{ display: "flex", justifyContent: "space-between", width: "100%", fontSize: "0.85rem" }}>
                                            <button
                                                type="button"
                                                onClick={() => { setOtpSent(false); setOtpCode(""); setOtpDemo(""); }}
                                                style={{ background: "none", border: "none", color: "#6b7280", cursor: "pointer", padding: 0 }}
                                            >
                                                Change number
                                            </button>
                                            <button
                                                type="button"
                                                onClick={handleSendLoginOtp}
                                                disabled={otpBusy || otpResendIn > 0}
                                                style={{ background: "none", border: "none", color: "#0e9f6e", cursor: otpResendIn > 0 ? "not-allowed" : "pointer", padding: 0, opacity: otpResendIn > 0 ? 0.6 : 1 }}
                                            >
                                                {otpResendIn > 0 ? `Resend in ${otpResendIn}s` : "Resend code"}
                                            </button>
                                        </div>
                                    )}
                                    <span className={LoginClasses.border}></span>
                                </form>
                            ) : (
                            <form onSubmit={handleSubmit(onSubmit)}>
                                <div className={LoginClasses["form-control"]}>
                                    <label htmlFor="email">Email or Mobile Number</label>
                                    <input
                                        id="email"
                                        type="text"
                                        autoComplete="username"
                                        placeholder="admin@clikgett.com or 98765 43210"
                                        {...register("EmailID", {
                                            required: "Email or mobile number is required!",
                                        })}
                                    />
                                    {errors?.EmailID && (
                                        <p className={LoginClasses.error}>
                                            {errors?.EmailID?.message}
                                        </p>
                                    )}
                                </div>
                                <div className={LoginClasses["form-control"]}>
                                    <label htmlFor="password">Password</label>
                                    <input
                                        id="password"
                                        type="password"
                                        placeholder="••••••••"
                                        {...register("Password", {
                                            required: "Password is required!",
                                        })}
                                    />
                                    {errors?.Password && (
                                        <p className={LoginClasses.error}>
                                            {errors?.Password?.message}
                                        </p>
                                    )}
                                </div>
                                <input type="submit" value="Log In" />
                                <span className={LoginClasses.border}></span>
                            </form>
                            )}
                        </>
                    ) : (
                        <div style={{ padding: "0 2.5rem" }}>
                            <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", marginBottom: "0.8rem" }}>
                                <FaShieldAlt color="#0e9f6e" size={24} />
                                <h3 style={{ margin: 0, padding: 0, fontSize: "1.5rem" }}>Two-Factor Verification</h3>
                            </div>

                            {smsNumbers.length > 0 && !useRecovery && (
                                <div role="tablist" style={{ display: "flex", gap: "0.3rem", backgroundColor: "#f3f4f6", padding: "0.25rem", borderRadius: "8px", marginBottom: "1rem" }}>
                                    <button type="button" role="tab" aria-selected={!useSms} onClick={() => setUseSms(false)} style={methodTabStyle(!useSms)}>
                                        <FaMobileAlt size={13} /> Authenticator app
                                    </button>
                                    <button type="button" role="tab" aria-selected={useSms} onClick={() => setUseSms(true)} style={methodTabStyle(useSms)}>
                                        <FaSms size={14} /> SMS code
                                    </button>
                                </div>
                            )}

                            {demoOtp && !useSms && (
                                <div style={{
                                    backgroundColor: "#fffbeb",
                                    border: "1px solid #fde68a",
                                    borderRadius: "8px",
                                    padding: "0.8rem",
                                    marginBottom: "1rem",
                                    fontSize: "0.85rem"
                                }}>
                                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "0.3rem" }}>
                                        <span style={{ fontWeight: 700, color: "#92400e", display: "flex", alignItems: "center", gap: "0.4rem" }}>
                                            <FaExclamationTriangle color="#d97706" /> Development Demo OTP Active
                                        </span>
                                        <span style={{ fontSize: "0.68rem", backgroundColor: "#fef3c7", color: "#92400e", border: "1px solid #f59e0b", padding: "0.1rem 0.4rem", borderRadius: "4px", fontWeight: 700 }}>
                                            DEV ONLY
                                        </span>
                                    </div>
                                    <p style={{ margin: "0 0 0.5rem 0", color: "#78350f", fontSize: "0.8rem", lineHeight: "1.3" }}>
                                        Email delivery (SMTP/Brevo) is pending. Temporary demo OTP is enabled for local development:
                                    </p>
                                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "0.5rem", backgroundColor: "#ffffff", padding: "0.4rem 0.6rem", borderRadius: "6px", border: "1px solid #fcd34d" }}>
                                        <div style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
                                            <span style={{ fontSize: "0.8rem", color: "#78350f", fontWeight: 600 }}>Demo Code:</span>
                                            <code style={{
                                                fontSize: "1.2rem",
                                                letterSpacing: "4px",
                                                fontWeight: 800,
                                                color: "#b45309"
                                            }}>
                                                {demoOtp}
                                            </code>
                                        </div>
                                        <button
                                            type="button"
                                            onClick={() => setVerificationCode(demoOtp)}
                                            style={{
                                                padding: "0.3rem 0.7rem",
                                                backgroundColor: "#0e9f6e",
                                                color: "#ffffff",
                                                border: "none",
                                                borderRadius: "4px",
                                                cursor: "pointer",
                                                fontSize: "0.75rem",
                                                fontWeight: 600
                                            }}
                                        >
                                            Auto-Fill
                                        </button>
                                    </div>
                                </div>
                            )}

                            {isSetupMode && !useSms && (
                                <div style={{
                                    backgroundColor: "#f0fdf4",
                                    border: "1px solid #bbf7d0",
                                    borderRadius: "8px",
                                    padding: "0.8rem",
                                    marginBottom: "1rem",
                                    fontSize: "0.85rem"
                                }}>
                                    <div style={{ fontWeight: 600, color: "#166534", marginBottom: "0.3rem" }}>
                                        🔐 Mandatory 2FA Setup
                                    </div>
                                    <p style={{ margin: "0 0 0.5rem 0", color: "#374151" }}>
                                        Scan this QR code with your Authenticator App (Google Authenticator, Microsoft Authenticator, or Authy), or type in the key below.
                                    </p>
                                    {qrUri && (
                                        <div style={{ display: "flex", justifyContent: "center", marginBottom: "0.6rem" }}>
                                            <div style={{ backgroundColor: "#ffffff", padding: "0.5rem", borderRadius: "6px", border: "1px solid #d1d5db", lineHeight: 0 }}>
                                                <QRCodeSVG value={qrUri} size={148} aria-label="Authenticator setup QR code" />
                                            </div>
                                        </div>
                                    )}
                                    <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", marginBottom: "0.5rem" }}>
                                        <code style={{
                                            backgroundColor: "#ffffff",
                                            padding: "0.3rem 0.6rem",
                                            borderRadius: "4px",
                                            border: "1px solid #d1d5db",
                                            fontSize: "0.85rem",
                                            letterSpacing: "1px",
                                            fontWeight: 700
                                        }}>
                                            {setupSecret}
                                        </code>
                                        <button
                                            type="button"
                                            onClick={handleCopySecret}
                                            style={{
                                                padding: "0.3rem 0.6rem",
                                                backgroundColor: "#0e9f6e",
                                                color: "#ffffff",
                                                border: "none",
                                                borderRadius: "4px",
                                                cursor: "pointer",
                                                fontSize: "0.75rem"
                                            }}
                                        >
                                            {copiedSecret ? "Copied!" : "Copy Key"}
                                        </button>
                                    </div>
                                    {recoveryCodes.length > 0 && (
                                        <div style={{ marginTop: "0.5rem", borderTop: "1px dashed #cbd5e1", paddingTop: "0.4rem" }}>
                                            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                                                <span style={{ fontSize: "0.75rem", color: "#475569" }}>Emergency Recovery Codes (Save these securely):</span>
                                                <button
                                                    type="button"
                                                    onClick={handleCopyRecoveryCodes}
                                                    style={{
                                                        background: "none",
                                                        border: "none",
                                                        color: "#0e9f6e",
                                                        cursor: "pointer",
                                                        fontSize: "0.75rem",
                                                        fontWeight: 600
                                                    }}
                                                >
                                                    {copiedCodes ? "Copied All" : "Copy Codes"}
                                                </button>
                                            </div>
                                        </div>
                                    )}
                                </div>
                            )}

                            <form onSubmit={handleVerify2FA} style={{ padding: 0, width: "100%", gap: "1rem" }}>
                                {!useRecovery && useSms ? (
                                    <div className={LoginClasses["form-control"]} style={{ width: "100%" }}>
                                        <span style={{ fontSize: "0.85rem", color: "#374151", marginBottom: "0.5rem" }}>
                                            {smsSentTo.length > 0
                                                ? `Code sent to ${smsSentTo.join(" and ")}. It is valid for 10 minutes.`
                                                : `We'll text a 6-digit code to ${smsNumbers.join(" and ")}.`}
                                        </span>
                                        <button
                                            type="button"
                                            onClick={handleSendSms}
                                            disabled={sendingSms || resendIn > 0}
                                            style={{
                                                width: "100%",
                                                height: "2.4rem",
                                                marginBottom: "0.8rem",
                                                backgroundColor: "#ffffff",
                                                color: "#0e9f6e",
                                                border: "1px solid #0e9f6e",
                                                borderRadius: "10px",
                                                fontSize: "0.9rem",
                                                fontWeight: 600,
                                                cursor: sendingSms || resendIn > 0 ? "not-allowed" : "pointer",
                                                opacity: sendingSms || resendIn > 0 ? 0.6 : 1
                                            }}
                                        >
                                            {sendingSms
                                                ? "Sending..."
                                                : resendIn > 0
                                                ? `Resend code in ${resendIn}s`
                                                : smsSentTo.length > 0 ? "Resend code" : "Send code by SMS"}
                                        </button>
                                        {smsSentTo.length > 0 && (
                                            <>
                                                <label htmlFor="sms-code" style={{ fontSize: "0.9rem", fontWeight: 600 }}>
                                                    6-Digit SMS Code
                                                </label>
                                                <input
                                                    id="sms-code"
                                                    type="text"
                                                    inputMode="numeric"
                                                    autoComplete="one-time-code"
                                                    maxLength={6}
                                                    autoFocus
                                                    placeholder="123456"
                                                    value={smsCode}
                                                    onChange={(e) => setSmsCode(e.target.value.replace(/\D/g, ""))}
                                                    style={{
                                                        letterSpacing: "6px",
                                                        fontSize: "1.3rem",
                                                        textAlign: "center",
                                                        fontWeight: 700
                                                    }}
                                                />
                                            </>
                                        )}
                                    </div>
                                ) : !useRecovery ? (
                                    <div className={LoginClasses["form-control"]} style={{ width: "100%" }}>
                                        <label htmlFor="totp-code" style={{ fontSize: "0.9rem", fontWeight: 600 }}>
                                            6-Digit Authenticator Code
                                        </label>
                                        <input
                                            id="totp-code"
                                            type="text"
                                            maxLength={6}
                                            autoFocus
                                            placeholder="123456"
                                            value={verificationCode}
                                            onChange={(e) => setVerificationCode(e.target.value.replace(/\D/g, ""))}
                                            style={{
                                                letterSpacing: "6px",
                                                fontSize: "1.3rem",
                                                textAlign: "center",
                                                fontWeight: 700
                                            }}
                                        />
                                        <span style={{ fontSize: "0.75rem", color: "#6b7280", marginTop: "0.2rem" }}>
                                            Enter the 6-digit code shown in your authenticator app
                                        </span>
                                    </div>
                                ) : (
                                    <div className={LoginClasses["form-control"]} style={{ width: "100%" }}>
                                        <label htmlFor="recovery-code" style={{ fontSize: "0.9rem", fontWeight: 600 }}>
                                            Emergency Recovery Code
                                        </label>
                                        <input
                                            id="recovery-code"
                                            type="text"
                                            placeholder="XXXX-XXXX"
                                            value={recoveryCodeInput}
                                            onChange={(e) => setRecoveryCodeInput(e.target.value.toUpperCase())}
                                            style={{
                                                letterSpacing: "2px",
                                                fontSize: "1.1rem",
                                                textAlign: "center",
                                                fontWeight: 600
                                            }}
                                        />
                                        <span style={{ fontSize: "0.75rem", color: "#6b7280", marginTop: "0.2rem" }}>
                                            Use one of your 8-character single-use emergency backup codes
                                        </span>
                                    </div>
                                )}

                                {!(useSms && !useRecovery && smsSentTo.length === 0) && (
                                <button
                                    type="submit"
                                    disabled={verifying}
                                    style={{
                                        width: "100%",
                                        height: "2.8rem",
                                        backgroundColor: "#0e9f6e",
                                        color: "white",
                                        border: "none",
                                        borderRadius: "10px",
                                        fontSize: "1rem",
                                        fontWeight: 600,
                                        cursor: verifying ? "not-allowed" : "pointer",
                                        opacity: verifying ? 0.7 : 1,
                                        display: "flex",
                                        alignItems: "center",
                                        justifyContent: "center",
                                        gap: "0.5rem"
                                    }}
                                >
                                    <FaKey size={14} />
                                    {verifying ? "Verifying..." : "Verify & Enter Admin Portal"}
                                </button>
                                )}
                            </form>

                            <div style={{ marginTop: "1rem", display: "flex", justifyContent: "space-between", alignItems: "center", fontSize: "0.85rem" }}>
                                <button
                                    type="button"
                                    onClick={() => setUseRecovery(!useRecovery)}
                                    style={{
                                        background: "none",
                                        border: "none",
                                        color: "#0e9f6e",
                                        cursor: "pointer",
                                        textDecoration: "underline",
                                        padding: 0
                                    }}
                                >
                                    {useRecovery
                                        ? (smsNumbers.length > 0 ? "Use Authenticator or SMS Code" : "Use Authenticator App Code")
                                        : "Lost phone? Use Backup Code"}
                                </button>

                                <button
                                    type="button"
                                    onClick={resetToLogin}
                                    style={{
                                        background: "none",
                                        border: "none",
                                        color: "#6b7280",
                                        cursor: "pointer",
                                        display: "flex",
                                        alignItems: "center",
                                        gap: "0.3rem",
                                        padding: 0
                                    }}
                                >
                                    <FaArrowLeft size={11} /> Back to Login
                                </button>
                            </div>
                        </div>
                    )}
                </div>
            </div>
        </div>
    );
}

export default Login;
