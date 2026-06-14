import {
  ArrowRight,
  BookOpen,
  Boxes,
  Cable,
  CheckCircle2,
  Code2,
  Download,
  FileJson,
  MousePointerClick,
  Network,
  Package,
  Plug,
  Route,
  ShieldCheck,
  Terminal,
} from "lucide-react"
import { useEffect, useState } from "react"
import extensionIcon from "../../src/chrome/extension/ui/icons/icon128.png"

type Page = "home" | "docs"
type DocsNavItem = readonly [id: string, label: string]

const homePoints = [
  {
    icon: Network,
    title: "统一协议",
    text: "Agent 只面对 BrowserController，不需要关心底层是 Playwright 还是 Chrome 插件。",
  },
  {
    icon: Plug,
    title: "两种运行时",
    text: "服务端自动化走 Playwright；真实用户浏览器会话走 Chrome extension。",
  },
  {
    icon: ShieldCheck,
    title: "清楚边界",
    text: "你的应用拥有连接、鉴权和客户端选择，controller 只负责浏览器动作。",
  },
]

const capabilityPreview = [
  ["页面", "navigate", "tabs", "navigate_back"],
  ["观察", "snapshot", "get_text", "network_list"],
  ["交互", "click", "type", "fill_form", "scroll"],
  ["环境", "screenshot", "download", "get_cookies"],
]

const docsGroups = [
  {
    title: "快速开始",
    items: [
      ["install", "安装"],
      ["choose-runtime", "选择运行时"],
      ["playwright", "Playwright 接入"],
      ["chrome", "Chrome 插件接入"],
    ],
  },
  {
    title: "核心概念",
    items: [
      ["overview", "定位"],
      ["lifecycle", "协议生命周期"],
      ["examples", "典型场景"],
    ],
  },
  {
    title: "API 参考",
    items: [
      ["capabilities", "能力清单"],
      ["types", "类型概览"],
      ["exports", "导出入口"],
      ["troubleshooting", "故障排查"],
    ],
  },
] as const

const docsNav: DocsNavItem[] = []
for (const group of docsGroups) {
  docsNav.push(...group.items)
}
const extensionZipUrl = `${withTrailingSlash(import.meta.env.BASE_URL)}assets/browser-control.zip`

const capabilityGroups = [
  {
    title: "页面与标签页",
    items: [
      ["create_session", "CreateSessionArgs", "CreateSessionResult", "创建或切换浏览器会话。"],
      ["close_session", "CloseSessionArgs", "CloseSessionResult", "关闭指定会话。"],
      ["navigate", "NavigateArgs", "NavigateResult", "打开目标 URL，并返回页面标题、URL 和快照。"],
      ["navigate_back", "NavigateBackArgs", "NavigateBackResult", "返回上一页，并返回新的页面状态。"],
      ["tabs", "TabsArgs", "TabsResult", "读取和管理标签页。"],
    ],
  },
  {
    title: "页面状态",
    items: [
      ["snapshot", "SnapshotArgs", "SnapshotResult", "获取可访问性结构，适合 Agent 判断下一步。"],
      ["get_text", "GetTextArgs", "GetTextResult", "提取当前页面文本。"],
      ["network_list", "NetworkListArgs", "NetworkListResult", "列出捕获到的网络请求。"],
      ["network_detail", "NetworkDetailArgs", "NetworkDetailResult", "读取单个网络请求详情。"],
    ],
  },
  {
    title: "用户交互",
    items: [
      ["click", "ClickArgs", "ClickResult", "点击元素引用或选择器。"],
      ["click_text_by_xy", "ClickTextByXyArgs", "ClickResult", "结合文字与坐标点击。"],
      ["type", "TypeArgs", "TypeResult", "输入文本，可选择逐字输入或提交。"],
      ["fill_form", "FillFormArgs", "FillFormResult", "批量填写表单字段。"],
      ["press", "PressArgs", "PressResult", "发送键盘按键。"],
      ["scroll", "ScrollArgs", "ScrollResult", "滚动页面或元素。"],
      ["drag", "DragArgs", "DragResult", "拖拽元素。"],
      ["hover", "HoverArgs", "HoverResult", "悬停到目标元素。"],
    ],
  },
  {
    title: "文件、等待与环境",
    items: [
      ["screenshot", "ScreenshotArgs", "ScreenshotResult", "截取页面截图。"],
      ["download", "DownloadArgs", "DownloadResult", "处理下载动作。"],
      ["upload_file", "UploadFileArgs", "UploadFileResult", "上传本地文件。"],
      ["handle_dialog", "HandleDialogArgs", "HandleDialogResult", "处理浏览器弹窗。"],
      ["wait_for", "WaitForArgs", "WaitForResult", "等待页面条件或变化。"],
      ["get_cookies", "GetCookiesArgs", "GetCookiesResult", "读取 cookie。"],
      ["run_code_unsafe", "RunCodeUnsafeArgs", "RunCodeUnsafeResult", "Playwright 专用，在服务端执行脚本。"],
    ],
  },
]

function App() {
  const [page, setPage] = useState<Page>(getPage)

  useEffect(() => {
    const syncPage = () => setPage(getPage())
    window.addEventListener("hashchange", syncPage)
    return () => window.removeEventListener("hashchange", syncPage)
  }, [])

  return (
    <div className="min-h-screen bg-paper text-ink">
      <Header page={page} />
      {page === "docs" ? <DocsPage /> : <HomePage />}
      <Footer />
    </div>
  )
}

function getPage(): Page {
  const hash = window.location.hash
  const docsHash = docsNav.some(([id]) => hash === `#${id}`)
  return hash === "#docs" || docsHash ? "docs" : "home"
}

function Header({ page }: { page: Page }) {
  return (
    <header className="sticky top-0 z-30 border-b border-ink/10 bg-paper/92 backdrop-blur">
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between px-5 sm:px-8">
        <a className="flex items-center gap-3 focus-ring" href="#">
          <img className="size-9" src={extensionIcon} alt="" />
          <div>
            <div className="font-mono text-[13px] font-semibold leading-none">
              <span className="hidden sm:inline">@yunke/</span>browser-control
            </div>
            <div className="mt-1 text-xs text-ink/58">BrowserController protocol</div>
          </div>
        </a>
        <nav className="flex items-center gap-1 rounded-full border border-ink/12 bg-white/45 p-1">
          <a className={navClass(page === "home")} href="#">
            首页
          </a>
          <a className={navClass(page === "docs")} href="#docs">
            文档
          </a>
        </nav>
      </div>
    </header>
  )
}

function HomePage() {
  return (
    <main>
      <section className="mx-auto grid max-w-7xl gap-10 px-5 py-14 sm:px-8 lg:grid-cols-[0.95fr_1.05fr] lg:py-20">
        <div className="flex flex-col justify-center">
          <div className="mb-5 w-fit rounded-full border border-green/20 bg-green/8 px-3 py-1 font-mono text-xs font-semibold text-green">
            npm package + Chrome extension
          </div>
          <h1 className="max-w-4xl text-balance text-5xl font-black leading-[0.96] tracking-normal sm:text-6xl lg:text-7xl">
            浏览器控制协议
          </h1>
          <p className="mt-6 max-w-2xl text-lg leading-8 text-ink/72">
            给 Agent 和自动化系统使用的 TypeScript 控制层。用同一组方法接入 Playwright 页面和真实 Chrome 会话。
          </p>
          <div className="mt-8 flex flex-col gap-3 sm:flex-row">
            <a className="button button-primary" href="#docs">
              <BookOpen className="size-4" />
              快速开始
            </a>
            <a className="button button-ghost" href="#home-capabilities">
              <MousePointerClick className="size-4" />
              查看能力
            </a>
            <a className="button button-quiet" href={extensionZipUrl} download="browser-control.zip">
              <Download className="size-4" />
              下载插件
            </a>
          </div>
        </div>
        <ProtocolBus />
      </section>

      <section className="border-y border-ink/10 bg-white/38">
        <div className="mx-auto grid max-w-7xl gap-px px-5 sm:grid-cols-3 sm:px-8">
          {homePoints.map((point) => (
            <article className="border-x border-ink/10 bg-paper px-6 py-8" key={point.title}>
              <point.icon className="mb-6 size-6 text-copper" />
              <h2 className="text-xl font-black">{point.title}</h2>
              <p className="mt-3 leading-7 text-ink/68">{point.text}</p>
            </article>
          ))}
        </div>
      </section>

      <section className="mx-auto grid max-w-7xl gap-8 px-5 py-14 sm:px-8 lg:grid-cols-[0.82fr_1.18fr]">
        <SectionIntro
          eyebrow="Why"
          title="统一调用入口"
          text="直接使用 Playwright 很适合单一运行时；browser-control 让工具层只依赖 BrowserController。"
        />
        <div className="grid gap-4 md:grid-cols-2">
          <CodePanel title="直接绑定运行时">{`await page.goto(url)
const text = await page.locator("main").innerText()
await page.locator("button").click()`}</CodePanel>
          <CodePanel title="依赖统一 controller">{`await controller.navigate({ url })
await controller.get_text({})
await controller.click({ target: "@e12" })`}</CodePanel>
        </div>
      </section>

      <section id="home-capabilities" className="bg-ink text-paper">
        <div className="mx-auto grid max-w-7xl gap-8 px-5 py-14 sm:px-8 lg:grid-cols-[0.78fr_1.22fr]">
          <SectionIntro
            eyebrow="Can do"
            title="能力概览"
            text="常用动作集中在页面、观察、交互和环境四类。API 参考提供参数、返回值和边界说明。"
            inverse
          />
          <div className="grid gap-3 sm:grid-cols-2">
            {capabilityPreview.map(([title, ...items]) => (
              <article className="rounded-[8px] border border-paper/14 bg-paper/8 p-5" key={title}>
                <h3 className="font-black">{title}</h3>
                <div className="mt-4 flex flex-wrap gap-2">
                  {items.map((item) => (
                    <span className="rounded-full bg-paper/12 px-3 py-1 font-mono text-xs font-bold text-paper/78" key={item}>
                      {item}
                    </span>
                  ))}
                </div>
              </article>
            ))}
          </div>
        </div>
      </section>

      <section className="mx-auto grid max-w-7xl gap-6 px-5 py-14 sm:px-8 lg:grid-cols-[1.05fr_0.95fr]">
        <article className="rounded-[8px] border border-ink/12 bg-white/42 p-6">
          <SectionIntro
            eyebrow="30 seconds"
            title="快速开始"
            text="安装包，选择运行时，拿到 controller，然后调用浏览器动作。"
          />
          <div className="mt-6">
            <CodePanel title="quick start">{`npm install @yunke/browser-control

await controller.navigate({ url: "https://example.com" })
const page = await controller.snapshot({})`}</CodePanel>
          </div>
          <a className="button button-primary mt-6" href="#docs">
            进入完整文档
            <ArrowRight className="size-4" />
          </a>
        </article>
        <article className="rounded-[8px] border border-ink/12 bg-white/42 p-6">
          <div className="mb-5 flex size-14 items-center justify-center rounded-[8px] bg-paper">
            <img className="size-10" src={extensionIcon} alt="Browser Control Chrome extension icon" />
          </div>
          <SectionIntro
            eyebrow="Examples"
            title="典型场景"
            text="截图、填表、提取文本和检查网络请求，是接入浏览器控制时最常见的四类动作。"
          />
          <div className="mt-6 grid gap-3">
            {["打开页面并截图", "填写登录或搜索表单", "提取页面正文", "读取网络请求详情"].map((item) => (
              <div className="flex items-center gap-3 rounded-[8px] border border-ink/10 bg-paper p-3" key={item}>
                <CheckCircle2 className="size-4 text-green" />
                <span className="text-sm font-semibold">{item}</span>
              </div>
            ))}
          </div>
        </article>
      </section>
    </main>
  )
}

function DocsPage() {
  return (
    <main className="mx-auto grid max-w-7xl gap-10 px-5 py-12 sm:px-8 lg:grid-cols-[300px_1fr]">
      <aside className="h-fit border-l-4 border-copper bg-white/40 p-5 lg:sticky lg:top-24">
        <a className="focus-ring font-mono text-xs font-bold uppercase text-copper" href="#">
          首页 / 文档
        </a>
        <h1 className="mt-5 text-3xl font-black leading-tight">使用文档</h1>
        <details className="mt-6 rounded-[8px] border border-ink/10 bg-paper p-3 lg:hidden" open>
          <summary className="cursor-pointer font-mono text-sm font-bold text-ink">文档目录</summary>
          <DocsNav className="mt-4" />
        </details>
        <DocsNav className="mt-6 hidden lg:grid" />
      </aside>

      <div className="grid gap-8">
        <DocCluster title="快速开始">
          <DocSection id="install" icon={Package} title="安装" intro="先在你的项目里安装 npm 包，再按运行环境选择 Playwright 或 Chrome 插件接入。">
            <CodePanel title="npm">npm install @yunke/browser-control</CodePanel>
          </DocSection>

          <DocSection id="choose-runtime" icon={Boxes} title="选择运行时" intro="根据浏览器运行位置选择入口：服务端浏览器使用 Playwright，本机真实会话使用 Chrome 插件。">
            <div className="grid gap-4 md:grid-cols-2">
              <RuntimeCard
                title="Playwright"
                suited="服务端任务、CI、可控浏览器环境"
                importLine={`import { PlaywrightBrowserController } from "@yunke/browser-control/playwright"`}
              />
              <RuntimeCard
                title="Chrome extension"
                suited="用户已登录的本机 Chrome、需要真实浏览器状态的任务"
                importLine={`import { ChromeClientManager } from "@yunke/browser-control/chrome"`}
              />
            </div>
          </DocSection>

          <DocSection id="playwright" icon={Terminal} title="Playwright 接入" intro="当浏览器由你的服务端创建和管理时，使用 Playwright runtime。">
            <CodePanel title="最小示例">{`import { chromium } from "playwright"
import { PlaywrightBrowserController } from "@yunke/browser-control/playwright"

const browser = await chromium.launch()
const context = await browser.newContext()
const controller = new PlaywrightBrowserController(context)

await controller.navigate({ url: "https://example.com" })
await controller.screenshot({})`}</CodePanel>
            <StepList
              items={[
                "创建 BrowserContext，再交给 PlaywrightBrowserController。",
                "业务层可以只保留 BrowserController 类型，后续切换运行时更容易。",
                "run_code_unsafe 会在服务端执行 JavaScript，用于需要脚本扩展的 Playwright 任务。",
              ]}
            />
          </DocSection>

          <DocSection id="chrome" icon={Cable} title="Chrome 插件接入" intro="Chrome 插件适合控制已经登录、带有真实用户状态的本机浏览器。你的服务端负责接收插件连接。">
            <a className="button button-primary mb-4 w-fit" href={extensionZipUrl} download="browser-control.zip">
              <Download className="size-4" />
              下载 Chrome 插件 zip
            </a>
            <CodePanel title="最小接入">{`import { ChromeClientManager } from "@yunke/browser-control/chrome"

const clients = new ChromeClientManager()

clients.attach(ws, { clientId: "chrome-a" })
clients.handleMessage(ws, message)

const controller = clients.getController("chrome-a")
await controller.navigate({ url: "https://example.com" })`}</CodePanel>
            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              <Hint title="应用负责">WebSocket server、鉴权、路由、clientId 生成和客户端选择。</Hint>
              <Hint title="manager 负责">客户端注册、请求转发、返回分发、断开后的 pending 请求清理。</Hint>
            </div>
            <div className="mt-4">
              <CodePanel title="任务消息">{`const clients = new ChromeClientManager({
  async onExtensionMessage(message, context) {
    if (message.action !== "run_task") return

    const page = await context.controller.snapshot({})
    await runTask({
      clientId: context.client.clientId,
      page,
      payload: message.payload,
    })

    context.reply({ ok: true, message: "accepted" })
  },
})`}</CodePanel>
            </div>
          </DocSection>
        </DocCluster>

        <DocCluster title="核心概念">
          <DocSection
            id="overview"
            icon={Route}
            title="定位"
            intro="@yunke/browser-control 不是一个完整浏览器平台，而是一层可复用的控制协议和运行时适配。"
          >
            <StepList
              items={[
                "你的业务层依赖 BrowserController 接口，调用 navigate、snapshot、click 等方法。",
                "PlaywrightBrowserController 在服务端控制 Playwright BrowserContext。",
                "ChromeClientManager 接受 Chrome 插件连接，再为每个 clientId 提供 controller。",
                "schemas、render 和 tools 子路径可被 Agent 工具层复用。",
              ]}
            />
          </DocSection>

          <DocSection id="lifecycle" icon={Plug} title="协议生命周期" intro="按这个顺序接入，最容易定位问题。">
            <div className="grid gap-3">
              <LifecycleStep command="attach(connection, { clientId })" text="插件连接成功后注册客户端。重复 clientId 默认替换旧连接。" />
              <LifecycleStep command="handleMessage(connection, message)" text="转交插件协议消息；browser-control.message 会进入 onExtensionMessage，其他非控制消息会被忽略。" />
              <LifecycleStep command="getController(clientId)" text="业务调用前选择目标浏览器。多客户端场景通过 clientId 取得对应 controller。" />
              <LifecycleStep command="controller.navigate(...)" text="controller 方法会转成 browser-control.request，并等待同 id 的 result 或 error。" />
              <LifecycleStep command="detach(connection)" text="WebSocket close 时清理连接，并让未完成请求快速失败。" />
            </div>
          </DocSection>

          <DocSection id="examples" icon={MousePointerClick} title="典型场景" intro="这些示例不绑定具体运行时，只展示 controller 层的动作组合。">
            <div className="grid gap-4">
              <ExampleCard title="截图" code={`await controller.navigate({ url })\nawait controller.screenshot({})`} />
              <ExampleCard title="填表" code={`await controller.snapshot({})\nawait controller.fill_form({ fields })`} />
              <ExampleCard title="网络检查" code={`await controller.network_list({})\nawait controller.network_detail({ id })`} />
            </div>
          </DocSection>
        </DocCluster>

        <DocCluster title="API 参考">
          <DocSection id="capabilities" icon={MousePointerClick} title="能力清单" intro="方法按使用场景分组。每行给出方法名、入参类型、返回类型和用途。">
            <div className="grid gap-4">
              {capabilityGroups.map((group) => (
                <article className="rounded-[8px] border border-ink/12 bg-white/48 p-5" key={group.title}>
                  <h3 className="text-xl font-black">{group.title}</h3>
                  <div className="mt-4 grid gap-3">
                    {group.items.map(([name, args, result, text]) => (
                      <div className="grid gap-2 border-t border-ink/10 pt-3 lg:grid-cols-[150px_1fr_1fr_1.2fr]" key={name}>
                        <code className="font-mono text-sm font-bold text-blue">{name}</code>
                        <code className="font-mono text-xs font-semibold text-copper">{args}</code>
                        <code className="font-mono text-xs font-semibold text-green">{result}</code>
                        <p className="leading-7 text-ink/68">{text}</p>
                      </div>
                    ))}
                  </div>
                </article>
              ))}
            </div>
          </DocSection>

          <DocSection id="types" icon={FileJson} title="类型概览" intro="类型命名遵循 MethodArgs / MethodResult；Chrome 协议类型围绕 request、result、error 和 hello。">
            <div className="grid gap-3 md:grid-cols-2">
              <Hint title="Controller">BrowserController、PlaywrightController、ChromeClientController。</Hint>
              <Hint title="Chrome client">ChromeClientInfo、ChromeTransportConnection、ChromeClientManagerOptions。</Hint>
              <Hint title="Protocol">ChromeControllerRequest、ChromeControllerResultMessage、ChromeControllerErrorMessage、ChromeControllerHelloMessage、ChromeControllerExtensionMessage。</Hint>
              <Hint title="Method mapping">ControllerArgs&lt;TMethod&gt; 和 ControllerResult&lt;TMethod&gt; 从 BrowserController 方法推导。</Hint>
            </div>
          </DocSection>

          <DocSection id="exports" icon={FileJson} title="导出入口" intro="按接入场景选择入口。">
            <div className="grid gap-3 md:grid-cols-2">
              {[
                ["@yunke/browser-control", "根入口。"],
                ["@yunke/browser-control/schemas", "BrowserController 类型和 action schema。"],
                ["@yunke/browser-control/playwright", "Playwright controller。"],
                ["@yunke/browser-control/chrome", "Chrome client manager 和协议类型。"],
                ["@yunke/browser-control/render", "结果渲染辅助。"],
                ["@yunke/browser-control/tools/definition", "Agent tool definition。"],
              ].map(([entry, text]) => (
                <div className="rounded-[8px] border border-ink/10 bg-white/48 p-4" key={entry}>
                  <code className="font-mono text-sm font-bold text-blue">{entry}</code>
                  <p className="mt-2 text-sm leading-6 text-ink/62">{text}</p>
                </div>
              ))}
            </div>
          </DocSection>

          <DocSection id="troubleshooting" icon={ShieldCheck} title="故障排查" intro="调用失败通常和连接状态、客户端选择或页面状态有关。">
            <StepList
              items={[
                "Chrome 插件连接不上：WebSocket 地址需要能访问你的服务端。",
                "调用没有返回：服务端收到插件消息后需要调用 handleMessage(connection, message)。",
                "多客户端调用错浏览器：使用 getController(clientId) 选择目标浏览器；action 参数不携带 clientId。",
                "请求超时：常见原因是插件连接已断开，或请求没有返回同 id 的 result / error。",
                "页面元素找不到：使用 snapshot 或 get_text 查看当前页面状态，再更新目标元素引用。",
              ]}
            />
          </DocSection>
        </DocCluster>
      </div>
    </main>
  )
}

function ProtocolBus() {
  return (
    <div className="rounded-[8px] border border-ink/12 bg-[#ECE5D5] p-4 shadow-[10px_10px_0_rgba(23,32,27,0.10)] sm:relative sm:min-h-[500px] sm:overflow-hidden sm:p-5 sm:shadow-[14px_14px_0_rgba(23,32,27,0.10)]">
      <div className="grid gap-3 sm:hidden">
        <MobileNode label="Agent app" value="select client" tone="blue" />
        <MobileNode label="BrowserController" value="navigate / snapshot / click" tone="copper" strong />
        <div className="grid grid-cols-2 gap-3">
          <MobileNode label="Playwright" value="server page" tone="green" />
          <MobileNode label="Chrome extension" value="real browser" tone="copper" />
        </div>
        <MobileNode label="Structured result" value="snapshot / network" tone="blue" />
      </div>
      <div className="hidden sm:block">
        <div className="absolute inset-x-10 top-1/2 h-[3px] bg-green/70" />
        <div className="absolute left-1/2 top-14 h-[78%] w-[3px] bg-blue/40" />
        <Node className="left-6 top-8" label="Agent app" value="select client" tone="blue" />
        <Node className="right-6 top-8" label="Playwright" value="server page" tone="green" />
        <Node className="left-6 bottom-8" label="Chrome extension" value="real browser" tone="copper" />
        <Node className="right-6 bottom-8" label="Structured result" value="snapshot / network" tone="blue" />
        <div className="absolute left-1/2 top-1/2 w-[78%] -translate-x-1/2 -translate-y-1/2 rounded-[8px] border-2 border-ink bg-paper p-5">
          <div className="mb-3 font-mono text-xs font-bold uppercase text-copper">BrowserController</div>
          <pre className="overflow-hidden text-sm leading-6 text-ink">
{`await controller.navigate({ url })
await controller.snapshot({})
await controller.click({ target: "@e12" })`}
          </pre>
        </div>
      </div>
    </div>
  )
}

function DocsNav({ className }: { className?: string }) {
  return (
    <div className={`grid gap-5 ${className ?? ""}`}>
      {docsGroups.map((group) => (
        <div key={group.title}>
          <div className="mb-2 font-mono text-xs font-bold uppercase text-green">{group.title}</div>
          <div className="grid gap-2 font-mono text-sm">
            {group.items.map(([id, title]) => (
              <a className="focus-ring text-ink/70 hover:text-ink" href={`#${id}`} key={id}>
                {title}
              </a>
            ))}
          </div>
        </div>
      ))}
    </div>
  )
}

function Node({ className, label, value, tone }: { className: string; label: string; value: string; tone: "blue" | "green" | "copper" }) {
  const toneClass = tone === "blue" ? "border-blue text-blue" : tone === "green" ? "border-green text-green" : "border-copper text-copper"

  return (
    <div className={`absolute z-10 w-44 rounded-[8px] border-2 bg-paper p-4 ${toneClass} ${className}`}>
      <div className="font-mono text-xs font-bold uppercase">{label}</div>
      <div className="mt-2 text-sm font-semibold text-ink">{value}</div>
    </div>
  )
}

function MobileNode({ label, value, tone, strong = false }: { label: string; value: string; tone: "blue" | "green" | "copper"; strong?: boolean }) {
  const toneClass = tone === "blue" ? "border-blue text-blue" : tone === "green" ? "border-green text-green" : "border-copper text-copper"

  return (
    <div className={`rounded-[8px] border-2 bg-paper p-3 ${toneClass}`}>
      <div className="font-mono text-[10px] font-bold uppercase">{label}</div>
      <div className={`mt-2 text-ink ${strong ? "font-mono text-xs font-semibold" : "text-sm font-semibold"}`}>{value}</div>
    </div>
  )
}

function DocCluster({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="grid gap-5">
      <div className="border-l-4 border-copper pl-4">
        <h2 className="text-4xl font-black leading-tight">{title}</h2>
      </div>
      {children}
    </div>
  )
}

function DocSection({ id, icon: Icon, title, intro, children }: { id: string; icon: typeof BookOpen; title: string; intro: string; children: React.ReactNode }) {
  return (
    <section className="scroll-mt-24 rounded-[8px] border border-ink/12 bg-white/48 p-6" id={id}>
      <div className="flex items-center gap-3">
        <Icon className="size-5 text-green" />
        <h3 className="text-2xl font-black">{title}</h3>
      </div>
      <p className="mt-4 max-w-3xl leading-7 text-ink/68">{intro}</p>
      <div className="mt-5">{children}</div>
    </section>
  )
}

function StepList({ items }: { items: string[] }) {
  return (
    <ul className="grid gap-3">
      {items.map((item) => (
        <li className="flex gap-3 leading-7 text-ink/72" key={item}>
          <CheckCircle2 className="mt-1 size-4 shrink-0 text-green" />
          <span>{item}</span>
        </li>
      ))}
    </ul>
  )
}

function RuntimeCard({ title, suited, importLine }: { title: string; suited: string; importLine: string }) {
  return (
    <article className="rounded-[8px] border border-ink/12 bg-paper p-5">
      <h3 className="text-xl font-black">{title}</h3>
      <p className="mt-3 leading-7 text-ink/68">{suited}</p>
      <code className="mt-4 block overflow-x-auto rounded-[6px] bg-blue/8 p-3 font-mono text-xs font-bold text-blue">
        {importLine}
      </code>
    </article>
  )
}

function LifecycleStep({ command, text }: { command: string; text: string }) {
  return (
    <article className="grid gap-2 rounded-[8px] border border-ink/10 bg-paper p-4 sm:grid-cols-[260px_1fr]">
      <code className="font-mono text-sm font-bold text-copper">{command}</code>
      <p className="leading-7 text-ink/68">{text}</p>
    </article>
  )
}

function ExampleCard({ title, code }: { title: string; code: string }) {
  return (
    <article className="rounded-[8px] border border-ink/10 bg-paper p-4">
      <h4 className="font-black">{title}</h4>
      <pre className="mt-3 whitespace-pre-wrap break-words font-mono text-[11px] leading-5 text-ink/72">
        <code>{code}</code>
      </pre>
    </article>
  )
}

function Hint({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="rounded-[8px] border border-ink/10 bg-paper p-4">
      <div className="font-mono text-xs font-bold uppercase text-green">{title}</div>
      <p className="mt-2 leading-7 text-ink/68">{children}</p>
    </div>
  )
}

function SectionIntro({ eyebrow, title, text, inverse = false }: { eyebrow: string; title: string; text: string; inverse?: boolean }) {
  return (
    <div>
      <div className={`font-mono text-xs font-bold uppercase ${inverse ? "text-copper" : "text-green"}`}>{eyebrow}</div>
      <h2 className="mt-3 max-w-xl text-4xl font-black leading-tight sm:text-5xl">{title}</h2>
      <p className={`mt-4 max-w-2xl text-lg leading-8 ${inverse ? "text-paper/70" : "text-ink/68"}`}>{text}</p>
    </div>
  )
}

function CodePanel({ title, children }: { title: string; children: string }) {
  return (
    <figure className="self-start overflow-hidden rounded-[8px] border border-ink/12 bg-ink text-paper">
      <figcaption className="flex items-center gap-2 border-b border-paper/12 px-4 py-3 font-mono text-xs font-bold text-paper/64">
        <Code2 className="size-4" />
        {title}
      </figcaption>
      <pre className="whitespace-pre-wrap break-words p-4 text-xs leading-6 sm:text-[13px]">
        <code>{children}</code>
      </pre>
    </figure>
  )
}

function Footer() {
  return (
    <footer className="border-t border-ink/10 px-5 py-8 sm:px-8">
      <div className="mx-auto flex max-w-7xl flex-col gap-3 text-sm text-ink/58 sm:flex-row sm:items-center sm:justify-between">
        <span>@yunke/browser-control</span>
        <span>Built for Playwright, Chrome extension, and agent-facing browser tools.</span>
      </div>
    </footer>
  )
}

function navClass(active: boolean) {
  return `rounded-full px-4 py-2 text-sm font-semibold transition focus-ring ${
    active ? "bg-ink text-paper" : "text-ink/64 hover:text-ink"
  }`
}

function withTrailingSlash(value: string) {
  return value.endsWith("/") ? value : `${value}/`
}

export { App }
