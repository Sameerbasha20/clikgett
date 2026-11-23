import React from "react";
import topnavclasses from "./navbar.module.css";
import User from "../../Assets/user.svg";
import GlobalSearch from "./GlobalSearch";
import NewOrderAlert from "./NewOrderAlert";
import StockAlert from "./StockAlert";
import { HiOutlineMenu } from "react-icons/hi";
import useStore from "../../Store";

function TopNav() {
    const setMobileNavOpen = useStore((s) => s.setMobileNavOpen);
    return (
        <div className={topnavclasses["TopNav"]}>
            {/* phones only (CSS): opens the side menu */}
            <button
                type="button"
                className={topnavclasses["menu-btn"]}
                aria-label="Open menu"
                onClick={() => setMobileNavOpen(true)}>
                <HiOutlineMenu size={24} />
            </button>
            <GlobalSearch />
            <StockAlert />
            <NewOrderAlert />
            <div className={topnavclasses["user"]}>
                <img src={User} alt="user" />
            </div>
        </div>
    );
}

export default TopNav;
