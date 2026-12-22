// Runs in <head> before paint, so a saved theme or a folded sidebar never flashes the other state first.
// A plain module: the layout runs on the server, where text exported by a "use client" file is only a reference.
export const THEME_KEY = "jinchin-theme";
export const NAV_KEY = "jinchin-nav";

export const BOOT_SCRIPT = `try{var d=document.documentElement.dataset,t=localStorage.getItem("${THEME_KEY}");if(t==="dark"||t==="light")d.theme=t;if(localStorage.getItem("${NAV_KEY}")==="mini")d.nav="mini"}catch(e){}`;
