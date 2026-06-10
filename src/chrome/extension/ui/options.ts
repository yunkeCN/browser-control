import "./styles.css"
import { mount } from "svelte"
import OptionsApp from "./OptionsApp.svelte"

mount(OptionsApp, {
  target: document.getElementById("app")!,
})
