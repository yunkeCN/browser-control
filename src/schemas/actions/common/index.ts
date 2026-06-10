export interface ArtifactRef {
  filePath: string;
  mimeType?: string;
  compact?: string;
  size?: string;
}

export interface TabInfo {
  /** 标签页 ID（chrome.tabs API 分配） */
  id: number;
  /** 标签页标题 */
  title: string;
  /** 标签页当前 URL */
  url: string;
  /** 是否为当前活跃标签页 */
  active: boolean;
  /** 打开此标签页的父标签页 ID（由链接 target="_blank" 打开时） */
  openerTabId?: number;
}

/**
 * 快照结果
 */
export interface SnapshotNode {
  /** ARIA 角色：'button'、'link'、'textbox'、'heading'、'img' 等 */
  role: string;
  /** 元素的无障碍名称（aria-label、label[for]、alt 文本等） */
  name?: string;
  /** 元素引用标识，格式为 @e<structureId>_<revision>，用于后续交互命令定位 */
  ref?: string;
  /** HTML 标签名（小写）：'div'、'button'、'input'、'a' 等 */
  tag: string;
  /** 元素的文本内容（截断后的可见文本） */
  text?: string;
  /** 元素的关键属性键值对（如 type、placeholder、href） */
  props?: Record<string, string>;
  /** 元素的交互状态 */
  state?: {
    /** 复选框/单选框是否选中 */
    checked?: boolean;
    /** 元素是否禁用 */
    disabled?: boolean;
    /** 折叠面板/树节点是否展开 */
    expanded?: boolean;
    /** 元素是否处于激活状态（如当前 tab） */
    active?: boolean;
    /** 层级深度（如 heading level: 1-6，tree item level） */
    level?: number;
    /** 按钮是否处于按下状态 */
    pressed?: boolean;
    /** 选项是否被选中（如 select option、tab） */
    selected?: boolean;
  };
  /** 子节点列表（嵌套的可访问性树） */
  children?: SnapshotNode[];
  /** 元素在视口中的边界矩形（像素坐标） */
  box?: { x: number; y: number; width: number; height: number };
}


/**
 * 元素描述信息
 */
export interface ElementInfo {
  /** HTML 标签名 */
  tag: string;
  /** 完整的 xpath 路径 */
  xpath: string;
  /** DOM id 属性 */
  id?: string;
  /** CSS class 属性 */
  className?: string;
  /** ARIA 角色 */
  role?: string;
  /** 元素文本内容 */
  text?: string;
  /** 元素边界矩形 */
  rect?: { x: number; y: number; width: number; height: number };
  /** 表单元素的 name 属性 */
  name?: string;
  /** input 元素的 type 属性：'text'、'password'、'checkbox' 等 */
  type?: string;
}

/** MutationObserver 捕获的 DOM 子树节点 */
export interface DomMutationNode {
  tag: string;
  id?: string;
  text?: string;
  /** 子节点在 after snapshot 中的 ARIA ref（若可定位），便于下游直接交互而无需再次 snapshot */
  ref?: string;
  children?: DomMutationNode[];
}

/** MutationObserver 记录的单项 DOM 变更 */
export interface DomMutation {
  /** 变更类型 */
  type: 'added' | 'removed' | 'attribute' | 'text';
  /** 变更元素的 ARIA 引用（与当前快照关联），元素不在可访问性树中则为 undefined */
  ariaRef?: string;
  /** 变更元素的基本标识 */
  target: { tag: string; id?: string; text?: string };
  /** childList: 新增的子节点（递归捕获子树） */
  added?: DomMutationNode[];
  /** childList: 被移除的子节点（平铺，不递归） */
  removed?: { tag: string; id?: string; text?: string }[];
  /** attributes: 变更的属性名 */
  attrName?: string;
  /** attributes: 旧值 */
  attrOld?: string | null | undefined;
  /** attributes: 新值 */
  attrNew?: string | null | undefined;
  /** characterData: 旧文本 */
  textOld?: string | null | undefined;
  /** characterData: 新文本 */
  textNew?: string | null | undefined;
}

/** 
 * Dom 结构变更观察结果
 */
export type DomDiffObservation = {
  /** dom 结果是否已经为稳定 */
  settle: boolean;
  /** MutationObserver 记录的细粒度变更 */
  mutations: DomMutation[];
}

export type BaseObservation = {
  /** 执行前的快照ID */
  beforeSnapshot: string;
  /** 执行后的快照ID */
  afterSnapshot: string;
  /** 持续时长 */
  duration: string;
  /** 触发的网络请求  */
  networks?: Array<{ id: string; url: string; responded: boolean }>;
  /** dom 结构变化 */
  domDiff?: DomDiffObservation;
}

export type FullObservation = BaseObservation & {
  /** 新标签信息 */
  newTab?: TabInfo;
  /** 新的URL */
  newUrl?: string;
  /** 新的页面标题 */
  newTitle?: boolean;
}
