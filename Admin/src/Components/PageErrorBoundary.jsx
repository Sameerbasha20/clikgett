import React from "react";

/**
 * Catches a crash while a page renders and shows what went wrong, instead of a blank screen.
 * The message (and the page name) is what support needs to find the cause.
 */
class PageErrorBoundary extends React.Component {
    constructor(props) {
        super(props);
        this.state = { error: null };
    }

    static getDerivedStateFromError(error) {
        return { error };
    }

    componentDidCatch(error, info) {
        console.error(`[Admin] ${this.props.page || "page"} crashed:`, error, info && info.componentStack);
    }

    render() {
        const { error } = this.state;
        if (!error) return this.props.children;
        return (
            <div style={{ padding: "48px 24px", maxWidth: "720px", margin: "0 auto", fontFamily: "inherit" }}>
                <h3 style={{ fontWeight: 700, color: "#1f2937" }}>This page could not be shown</h3>
                <p style={{ color: "#4b5563" }}>
                    Something on this page failed while loading. Reload to try again. If it keeps happening, send
                    the message below to support.
                </p>
                <pre
                    style={{
                        whiteSpace: "pre-wrap",
                        background: "#fef2f2",
                        border: "1px solid #fecaca",
                        color: "#991b1b",
                        borderRadius: "8px",
                        padding: "12px",
                        fontSize: "0.85rem",
                    }}
                >
                    {`${this.props.page || window.location.pathname}: ${error.message || String(error)}`}
                </pre>
                <div style={{ display: "flex", gap: "8px" }}>
                    <button className="btn btn-success" onClick={() => window.location.reload()}>Reload</button>
                    <button className="btn btn-outline-secondary" onClick={() => { window.location.href = "/dashboard"; }}>
                        Go to dashboard
                    </button>
                </div>
            </div>
        );
    }
}

export default PageErrorBoundary;
