import Type, { type TProperties } from "typebox"

/** Define the structure of a tool */
type ToolDefinition<T extends Type.TObject> = {
  name: string;
  description: string;
  label: string;
  parameters: T;
}

export const HandleDialogParameters = Type.Object({
  /** CSS selector */
  accept: Type.Boolean({ description: "Whether to accept the dialog, default is true" }),
  /** Match the target element by text content */
  promptText: Type.Optional(Type.String({ description: "Text to enter in a prompt dialog; only valid for prompt dialogs" })),
})

export const HandleDialogTool: ToolDefinition<typeof HandleDialogParameters > = {
  name: "handle_dialog",
  description: "Handle browser dialogs (alert, confirm, prompt)",
  label: "dialog",
  parameters: HandleDialogParameters
}
