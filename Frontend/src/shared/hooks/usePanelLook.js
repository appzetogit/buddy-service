import { useEffect } from "react"
// The admin look (cards, type, forms, tables) for the Restaurant and Seller panels.
// Pages go inside `admin-food-look`; the page background wrapper gets `admin-shell`.
// admin-brand-theme.css is left out on purpose: it would turn red/amber (veg, status) black.
import "@/shared/styles/admin-food-look.css"
import "@/shared/styles/admin-manager-look.css"

export default function usePanelLook() {
  useEffect(() => {
    document.documentElement.classList.add("mgr-look")
    return () => document.documentElement.classList.remove("mgr-look")
  }, [])
}
