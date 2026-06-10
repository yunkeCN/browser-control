<script lang="ts">
  export let title: string
  export let code: string
</script>

<div class="overflow-hidden rounded-bc border border-bc-border bg-bc-bg">
  <div class="border-b border-bc-border bg-bc-surface-soft px-3 py-2 text-xs font-semibold text-bc-text">{title}</div>
  <pre class="mono max-h-80 overflow-auto p-3 text-xs leading-5 text-bc-text"><code>{code}</code></pre>
</div>

