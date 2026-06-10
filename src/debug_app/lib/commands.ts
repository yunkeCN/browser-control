export type FieldType =
  | "text"
  | "number"
  | "boolean"
  | "textarea"
  | "select"
  | "json"
  | "stringArray"

export interface Field {
  name: string
  label: string
  type: FieldType
  required?: boolean
  placeholder?: string
  help?: string
  options?: string[]
  /** default value used to seed the form */
  default?: unknown
  rows?: number
}

export interface Command {
  /** BrowserController method name */
  id: string
  /** Human label (Chinese) */
  label: string
  group: string
  description: string
  fields: Field[]
}

// ---- shared field fragments -------------------------------------------------

const targetFields: Field[] = [
  { name: "target", label: "target", type: "text", placeholder: "@e 元素引用，如 @e12_1" },
  { name: "element", label: "element", type: "text", placeholder: "CSS 选择器，如 #submit" },
]

const baseClickFields: Field[] = [
  { name: "obsSeconds", label: "obsSeconds", type: "number", placeholder: "观察变化秒数，如 2" },
  { name: "force", label: "force", type: "boolean", help: "跳过可见性检查" },
  { name: "clickCount", label: "clickCount", type: "number", placeholder: "1 单击 / 2 双击" },
  { name: "modifiers", label: "modifiers", type: "stringArray", placeholder: "Alt, Control, Meta, Shift" },
  { name: "button", label: "button", type: "select", options: ["", "left", "right", "middle"] },
  {
    name: "interceptRequests",
    label: "interceptRequests",
    type: "json",
    placeholder: '{ "filter": "/api", "startIndex": 0, "maxRequests": 10 }',
  },
]

// ---- command catalog --------------------------------------------------------

export const COMMANDS: Command[] = [
  // ===== 会话 =====
  {
    id: "create_session",
    label: "创建会话",
    group: "会话",
    description: "创建或复用一个浏览器会话（持久 profile）。",
    fields: [{ name: "name", label: "name", type: "text", required: true, default: "default" }],
  },
  {
    id: "close_session",
    label: "关闭会话",
    group: "会话",
    description: "关闭指定会话，省略 name 则关闭当前活跃会话。",
    fields: [{ name: "name", label: "name", type: "text", placeholder: "留空关闭当前会话" }],
  },

  // ===== 导航 =====
  {
    id: "navigate",
    label: "导航",
    group: "导航",
    description: "在当前或新标签页打开 URL，并返回快照。",
    fields: [
      { name: "url", label: "url", type: "text", required: true, placeholder: "https://example.com" },
      { name: "newTab", label: "newTab", type: "boolean" },
      { name: "timeoutMs", label: "timeoutMs", type: "number", placeholder: "默认 30000" },
    ],
  },
  {
    id: "navigate_back",
    label: "后退",
    group: "导航",
    description: "在指定标签页执行浏览器后退。",
    fields: [{ name: "tabId", label: "tabId", type: "text", required: true }],
  },
  {
    id: "tabs",
    label: "标签页管理",
    group: "导航",
    description: "列出 / 关闭 / 切换标签页。",
    fields: [
      { name: "action", label: "action", type: "select", required: true, options: ["list", "close", "select"], default: "list" },
      { name: "tabId", label: "tabId", type: "text", placeholder: "close/select 时使用" },
      { name: "match", label: "match", type: "text", placeholder: "按标题或 URL 子串匹配" },
    ],
  },

  // ===== 页面状态 =====
  {
    id: "snapshot",
    label: "可访问性快照",
    group: "页面状态",
    description: "抓取页面 ARIA 可访问性树，支持多维过滤。",
    fields: [
      { name: "tabId", label: "tabId", type: "number" },
      { name: "boxes", label: "boxes", type: "boolean", help: "包含元素 bounding box" },
      { name: "roles", label: "roles", type: "stringArray", placeholder: "button, link" },
      { name: "tags", label: "tags", type: "stringArray", placeholder: "a, button, input" },
      { name: "textIncludes", label: "textIncludes", type: "text" },
      { name: "visibleTextOnly", label: "visibleTextOnly", type: "boolean" },
      { name: "viewportOnly", label: "viewportOnly", type: "boolean" },
    ],
  },
  {
    id: "get_text",
    label: "获取文本",
    group: "页面状态",
    description: "提取页面或指定元素的可见文本。",
    fields: targetFields,
  },
  {
    id: "network_list",
    label: "网络请求列表",
    group: "页面状态",
    description: "列出已捕获的网络请求，支持过滤与全文搜索。",
    fields: [
      { name: "tabId", label: "tabId", type: "number" },
      { name: "method", label: "method", type: "text", placeholder: "GET / POST" },
      { name: "statusCode", label: "statusCode", type: "number", placeholder: "200 / 404" },
      { name: "urlFilter", label: "urlFilter", type: "text", placeholder: "URL 子串" },
      { name: "responseSearch", label: "responseSearch", type: "text", placeholder: "响应体全文搜索" },
      { name: "limit", label: "limit", type: "number" },
      { name: "lastSeconds", label: "lastSeconds", type: "number" },
    ],
  },
  {
    id: "get_cookies",
    label: "获取 Cookies",
    group: "页面状态",
    description: "获取当前标签页的 Cookie，返回 key=value 字符串。",
    fields: [
      { name: "tabId", label: "tabId", type: "number", placeholder: "不传则取当前活跃标签页" },
    ],
  },
  {
    id: "network_detail",
    label: "网络请求详情",
    group: "页面状态",
    description: "获取单个请求的完整请求/响应内容。",
    fields: [{ name: "requestId", label: "requestId", type: "text", required: true }],
  },

  // ===== 交互 =====
  {
    id: "click",
    label: "点击",
    group: "交互",
    description: "通过引用或选择器点击元素。",
    fields: [
      ...targetFields,
      { name: "scrollToViewFirst", label: "scrollToViewFirst", type: "boolean" },
      ...baseClickFields,
    ],
  },
  {
    id: "click_text_by_xy",
    label: "文本/坐标点击",
    group: "交互",
    description: "按文本内容或视口坐标点击。",
    fields: [
      { name: "text", label: "text", type: "text", placeholder: "按文本匹配目标" },
      { name: "x", label: "x", type: "number" },
      { name: "y", label: "y", type: "number" },
      { name: "roles", label: "roles", type: "stringArray", placeholder: "button, link" },
      ...baseClickFields,
    ],
  },
  {
    id: "scroll",
    label: "滚动",
    group: "交互",
    description: "滚动页面或在指定元素/坐标处滚动。",
    fields: [
      { name: "deltaX", label: "deltaX", type: "number" },
      { name: "deltaY", label: "deltaY", type: "number", placeholder: "正数向下" },
      {
        name: "mousePosition",
        label: "mousePosition",
        type: "json",
        placeholder: '{ "in_target": "@e3_1" } 或 { "pointX": 100, "pointY": 200 }',
      },
    ],
  },
  {
    id: "drag",
    label: "拖拽",
    group: "交互",
    description: "按坐标或元素引用进行拖拽（二选一）。",
    fields: [
      {
        name: "__raw",
        label: "参数 (JSON)",
        type: "json",
        required: true,
        rows: 5,
        default: JSON.stringify({ startX: 0, startY: 0, endX: 100, endY: 100 }, null, 2),
        help: "坐标式 {startX,startY,endX,endY} 或元素式 {startTarget,endTarget}",
      },
    ],
  },
  {
    id: "hover",
    label: "悬停",
    group: "交互",
    description: "将鼠标悬停到目标元素。",
    fields: targetFields,
  },
  {
    id: "press",
    label: "按键",
    group: "交互",
    description: "在可选目标元素上按下键盘按键。",
    fields: [
      ...targetFields,
      { name: "key", label: "key", type: "text", required: true, placeholder: "Enter / Tab / Escape / a" },
      { name: "modifiers", label: "modifiers", type: "stringArray", placeholder: "Alt, Control, Meta, Shift" },
    ],
  },
  {
    id: "type",
    label: "输入文本",
    group: "交互",
    description: "向输入框填充文本，可选提交。",
    fields: [
      ...targetFields,
      { name: "text", label: "text", type: "textarea", required: true, rows: 3 },
      { name: "submit", label: "submit", type: "boolean", help: "输入后回车提交" },
      { name: "slowly", label: "slowly", type: "boolean", help: "逐字符输入" },
    ],
  },
  {
    id: "fill_form",
    label: "填充表单",
    group: "交互",
    description: "批量填充多个表单字段。",
    fields: [
      {
        name: "fields",
        label: "fields",
        type: "json",
        required: true,
        rows: 8,
        default: JSON.stringify(
          [{ name: "用户名", type: "textbox", value: "alice", inputElement: "#username" }],
          null,
          2,
        ),
      },
    ],
  },
  {
    id: "upload_file",
    label: "上传文件",
    group: "交互",
    description: "向 input[type=file] 设置文件路径。",
    fields: [
      { name: "inputTarget", label: "inputTarget", type: "text", placeholder: "@e 引用" },
      { name: "inputElement", label: "inputElement", type: "text", placeholder: "CSS 选择器" },
      { name: "paths", label: "paths", type: "stringArray", required: true, placeholder: "/abs/path/a.png, /abs/path/b.pdf" },
    ],
  },
  {
    id: "handle_dialog",
    label: "处理对话框",
    group: "交互",
    description: "接受或取消当前待处理的 dialog。",
    fields: [
      { name: "accept", label: "accept", type: "boolean", required: true, default: true },
      { name: "promptText", label: "promptText", type: "text", placeholder: "prompt 对话框的输入" },
    ],
  },
  {
    id: "evaluate",
    label: "执行脚本",
    group: "交互",
    description: "在页面或元素上下文中执行 JS 表达式/函数。",
    fields: [
      ...targetFields,
      {
        name: "function",
        label: "function",
        type: "textarea",
        required: true,
        rows: 5,
        default: "() => document.title",
        placeholder: "() => {...} 或 (element) => {...}",
      },
    ],
  },

  // ===== 截图/下载 =====
  {
    id: "screenshot",
    label: "截图",
    group: "截图/下载",
    description: "截取视口、指定区域或整页。",
    fields: [
      { name: "tabId", label: "tabId", type: "number" },
      { name: "format", label: "format", type: "select", options: ["", "png", "jpeg", "webp"] },
      { name: "quality", label: "quality", type: "number", placeholder: "0-100 (jpeg/webp)" },
      { name: "fullPage", label: "fullPage", type: "boolean" },
      {
        name: "clip",
        label: "clip",
        type: "json",
        placeholder: '{ "x": 0, "y": 0, "width": 400, "height": 300, "scale": 1 }',
      },
    ],
  },
  {
    id: "download",
    label: "下载文件",
    group: "截图/下载",
    description: "从 URL 下载文件到本地下载目录。",
    fields: [
      { name: "url", label: "url", type: "text", required: true, placeholder: "https://.../file.pdf" },
      { name: "filename", label: "filename", type: "text", placeholder: "自定义保存名" },
      { name: "saveAs", label: "saveAs", type: "boolean", help: "显示另存为对话框" },
    ],
  },
]

export const GROUPS = [...new Set(COMMANDS.map((c) => c.group))]

export function commandById(id: string): Command | undefined {
  return COMMANDS.find((c) => c.id === id)
}
