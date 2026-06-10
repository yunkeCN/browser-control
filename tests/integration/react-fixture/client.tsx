/// <reference lib="dom" />

import React, { useState } from "react"
import { createRoot } from "react-dom/client"

function App() {
  const [name, setName] = useState("")
  const [bio, setBio] = useState("")
  const [agree, setAgree] = useState(false)
  const [shipping, setShipping] = useState("standard")
  const [plan, setPlan] = useState("Basic")
  const [volume, setVolume] = useState("25")
  const [saveStatus, setSaveStatus] = useState("idle")
  const [panelOpen, setPanelOpen] = useState(false)
  const [coordinateStatus, setCoordinateStatus] = useState("waiting")
  const [hoverStatus, setHoverStatus] = useState("idle")
  const [doubleClickStatus, setDoubleClickStatus] = useState("idle")
  const [modifiedClickStatus, setModifiedClickStatus] = useState("idle")
  const [quickEntry, setQuickEntry] = useState("")
  const [quickSubmit, setQuickSubmit] = useState("none")
  const [uploadStatus, setUploadStatus] = useState("none")
  const [dropStatus, setDropStatus] = useState("empty")
  const [freeDragStatus, setFreeDragStatus] = useState("empty")
  const [bottomStatus, setBottomStatus] = useState("idle")

  async function save() {
    await fetch("/api/save?phase=first", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, bio, agree, shipping, plan, volume }),
    })
    const response = await fetch("/api/save?phase=second", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, bio, agree, shipping, plan, volume }),
    })
    const payload = await response.json()
    setSaveStatus(payload.ok ? "saved" : "failed")
    document.body.dataset.saved = payload.ok ? "yes" : "no"
  }

  return (
    <main>
      <h1>Browser Control Lab</h1>

      <section aria-label="Complex form">
        <label>
          Name
          <input id="name" aria-label="Name" value={name} onChange={(event) => setName(event.currentTarget.value)} />
        </label>
        <label>
          Bio
          <textarea id="bio" aria-label="Bio" value={bio} onChange={(event) => setBio(event.currentTarget.value)} />
        </label>
        <label>
          <input id="agree" type="checkbox" checked={agree} onChange={(event) => setAgree(event.currentTarget.checked)} />
          Agree to terms
        </label>
        <fieldset>
          <legend>Shipping</legend>
          <label>
            <input
              id="shipping-standard"
              name="shipping"
              type="radio"
              checked={shipping === "standard"}
              onChange={() => setShipping("standard")}
            />
            Standard
          </label>
          <label>
            <input
              id="shipping-express"
              name="shipping"
              type="radio"
              checked={shipping === "express"}
              onChange={() => setShipping("express")}
            />
            Express
          </label>
        </fieldset>
        <label>
          Plan
          <select id="plan" aria-label="Plan" value={plan} onChange={(event) => setPlan(event.currentTarget.value)}>
            <option>Basic</option>
            <option>Advanced</option>
            <option>Enterprise</option>
          </select>
        </label>
        <label>
          Volume
          <input
            id="volume"
            aria-label="Volume"
            type="range"
            min="0"
            max="100"
            value={volume}
            onChange={(event) => setVolume(event.currentTarget.value)}
          />
        </label>
        <input
          id="avatar"
          aria-label="Avatar"
          type="file"
          onChange={(event) => setUploadStatus(String(event.currentTarget.files?.length ?? 0))}
        />
      </section>

      <section aria-label="Interactions">
        <button id="save" onClick={save}>Save</button>
        <p id="save-status">{saveStatus}</p>

        <button id="panel-button" onClick={() => setPanelOpen(true)}>Open panel</button>
        {panelOpen && <aside id="panel">Panel is open</aside>}

        <button id="coordinate-button" onClick={() => setCoordinateStatus("coordinate-clicked")}>Coordinate action</button>
        <p id="coordinate-status">{coordinateStatus}</p>

        <button id="hover-card" onMouseEnter={() => setHoverStatus("hovered")}>Hover card</button>
        <p id="hover-status">{hoverStatus}</p>

        <button id="double-click" onDoubleClick={() => setDoubleClickStatus("double-clicked")}>Double action</button>
        <p id="double-click-status">{doubleClickStatus}</p>

        <button
          id="modified-click"
          onClick={(event) => {
            if (event.shiftKey) setModifiedClickStatus("shift-click")
          }}
          onContextMenu={(event) => {
            event.preventDefault()
            setModifiedClickStatus("right-click")
          }}
        >
          Modified action
        </button>
        <p id="modified-click-status">{modifiedClickStatus}</p>

        <input
          id="quick-entry"
          aria-label="Quick entry"
          value={quickEntry}
          onChange={(event) => setQuickEntry(event.currentTarget.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") setQuickSubmit(event.currentTarget.value)
            if (event.altKey && event.key === "Enter") setQuickSubmit("alt-enter")
          }}
        />
        <p id="quick-submit">{quickSubmit}</p>

        <div
          id="drag-source"
          role="button"
          draggable
          onDragStart={(event) => event.dataTransfer.setData("text/plain", "card-1")}
        >
          Drag card
        </div>
        <div
          id="drop-target"
          role="region"
          aria-label="Drop target"
          onDragOver={(event) => event.preventDefault()}
          onDrop={(event) => setDropStatus(event.dataTransfer.getData("text/plain"))}
        >
          Drop zone: <span id="drop-status">{dropStatus}</span>
        </div>

        <div
          id="free-drag-source"
          role="button"
          onMouseDown={() => {
            document.body.dataset.freeDrag = "active"
          }}
        >
          Free drag source
        </div>
        <div
          id="free-drag-target"
          role="region"
          aria-label="Free drag target"
          onMouseUp={() => {
            if (document.body.dataset.freeDrag === "active") setFreeDragStatus("coordinate-dropped")
            document.body.dataset.freeDrag = ""
          }}
        >
          Coordinate drop: <span id="free-drag-status">{freeDragStatus}</span>
        </div>
      </section>

      <section aria-label="State output">
        <output id="form-state">
          {JSON.stringify({ name, bio, agree, shipping, plan, volume, uploadStatus, quickSubmit, dropStatus, freeDragStatus })}
        </output>
        <p id="targeted-text">Targeted element text</p>
      </section>

      <div style={{ height: 1600, paddingTop: 900 }}>
        <button id="bottom-button" onClick={() => setBottomStatus("bottom-clicked")}>Bottom marker</button>
        <p id="bottom-status">{bottomStatus}</p>
      </div>
    </main>
  )
}

createRoot(document.getElementById("root")!).render(<App />)
