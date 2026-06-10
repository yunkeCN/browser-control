import "./styles.css"
import { mount } from "svelte"
import SidebarApp from "./SidebarApp.svelte"

mount(SidebarApp, {
  target: document.getElementById("app")!,
})
