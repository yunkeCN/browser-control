/**
 * dom-diff 已简化。
 *
 * 原先基于 MutationObserver 操作日志 + 噪音过滤 + ARIA 关联的链路已废弃，
 * 现在使用 src/shared/aria-diff.ts 对前后 ARIA 快照树做直接 diff。
 *
 * 该文件保留作为模块占位，后续可在此添加 DOM 级别的辅助工具。
 */

export {}
