import React, { useState, useEffect } from "react";
import navbarClasses from "./navbar.module.css";
import { useNavigate, NavLink } from "react-router-dom";
import { menuSections, canOpen } from "./Config";
import { HiOutlineLogout } from "react-icons/hi";
import useStore from "../../Store";
import Logo from "../../Assets/logo.jpeg";
function SideNav(props) {
    const isactive = props.isactive;
    // eslint-disable-next-line
    const [adminuser, setadminuser] = useState(false);
    const { showNavbar: show, setshowNavbar: setshow, mobileNavOpen, setMobileNavOpen } = useStore(
        (state) => state
    );
    const Navigate = useNavigate();
    const [windowWidth, setWindowWidth] = useState(window.innerWidth);

    useEffect(() => {
        const handleResize = () => {
            setWindowWidth(window.innerWidth);
        };

        window.addEventListener("resize", handleResize);

        handleResize();

        return () => {
            window.removeEventListener("resize", handleResize);
        };
    }, []);
    useEffect(() => {
        if (windowWidth <= 767) {
            if (show) {
                setshow(false);
            }
        } else if (!show && windowWidth >= 767) {
            setshow(true);
        }
    }, [windowWidth]);
    // Phones: the menu is a slide-out drawer (opened from the top bar), always with labels.
    const isMobile = windowWidth <= 767;
    const labels = show || isMobile;
    const closeMobile = () => { if (isMobile) setMobileNavOpen(false); };
    useEffect(() => {
        if (!isMobile && mobileNavOpen) setMobileNavOpen(false);
        // eslint-disable-next-line
    }, [isMobile]);
    useEffect(() => {
        try {
            const userdata = JSON.parse(sessionStorage.getItem("admindata"));
            if (userdata && (userdata.role === 1 || userdata.Role === 1)) {
                setadminuser(true);
            }
        } catch (e) {}
    }, []);

    const logouthandler = () => {
        if (window.confirm("Are you sure you want to logout")) {
            sessionStorage.clear();
            // window.location.reload();
            Navigate("/");
        }
    };
    return (
        <>
            {/*     <div
                className={`${!show ? navbarClasses["backdrop"] : ""}`}
                onClick={() => {
                    setDropdown("");
                }}></div> */}
            {isMobile && mobileNavOpen && (
                <div className={navbarClasses["mobile-backdrop"]} onClick={closeMobile} />
            )}
            <div
                className={`${navbarClasses["Container"]} ${
                    isMobile
                        ? `${navbarClasses["mobile-drawer"]} ${mobileNavOpen ? navbarClasses["mobile-open"] : ""}`
                        : !show ? navbarClasses["hide"] : ""
                }`}>
                <div>
                    <div className={navbarClasses["hamburger"]}>
                        <img
                            className={!labels ? navbarClasses["img-size"] : undefined}
                            src={Logo}
                            alt="logo"
                        />
                    </div>

                    <div className={navbarClasses["navlinks"]}>
                        {menuSections.map((section) => ({ ...section, items: section.items.filter((m) => canOpen(m.area)) }))
                            .filter((section) => section.items.length)
                            .map((section) => (
                            <div key={section.title || "main"}>
                                {section.title && labels && (
                                    <div className={navbarClasses["section-title"]}>{section.title}</div>
                                )}
                                {section.items.map((menuData) => (
                                    <NavLink
                                        key={menuData.menuLink}
                                        to={menuData.menuLink}
                                        title={menuData.name}
                                        onClick={closeMobile}
                                        className={
                                            isactive === menuData.active
                                                ? navbarClasses["navActive"]
                                                : navbarClasses["navInactive"]
                                        }>
                                        <menuData.icon className={navbarClasses["nav-icon"]} />
                                        {labels && <span>{menuData.name}</span>}
                                    </NavLink>
                                ))}
                            </div>
                        ))}
                        <div className={navbarClasses["logout"]}>
                            <button type="button" onClick={logouthandler}>
                                <HiOutlineLogout size={22} />
                                {labels && <span>Logout</span>}
                            </button>
                        </div>
                    </div>
                </div>
            </div>
        </>
    );
}

export default SideNav;
