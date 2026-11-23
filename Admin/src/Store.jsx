import { create } from "zustand";
const initialState = {
    showNavbar: true,
    mobileNavOpen: false, // phone: side menu slid open
    ActiveTab: "",
};
const useStore = create((set) => ({
    ...initialState,
    setshowNavbar: (auth) => set((state) => ({ ...state, showNavbar: auth })),
    setMobileNavOpen: (open) => set((state) => ({ ...state, mobileNavOpen: open })),
}));
export default useStore;
