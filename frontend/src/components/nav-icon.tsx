import {
  Building2, ChartNoAxesColumn, ClipboardList, FileText, History, LayoutDashboard, ListChecks, Landmark, Package, Search, Settings, Upload, Users, type LucideIcon,
} from "lucide-react";
import type { NavItem } from "@/lib/nav";

const ICON: Record<NavItem["href"], LucideIcon> = {
  "/dashboard": LayoutDashboard,
  "/invoice": Upload,
  "/shipments": Package,
  "/queue": ListChecks,
  "/lookup": Search,
  "/quotes": FileText,
  "/customers": Building2,
  "/history": History,
  "/users": Users,
  "/overview": ChartNoAxesColumn,
  "/audit": ClipboardList,
  "/company": Landmark,
  "/account": Settings,
};

export function NavIcon({ href }: { href: NavItem["href"] }) {
  const Icon = ICON[href];
  return <Icon className="size-4 shrink-0" strokeWidth={1.75} aria-hidden />;
}
