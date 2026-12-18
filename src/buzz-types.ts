// Minimal structural types for Buzz 1.0.14–1.0.21 plugin services (no runtime imports).

export type ReactLike = {
  createElement: (
    type: unknown,
    props: Record<string, unknown> | null,
    ...children: unknown[]
  ) => unknown;
  Fragment: unknown;
  useState: <T>(initial: T | (() => T)) => [T, (next: T | ((prev: T) => T)) => void];
  useEffect: (effect: () => void | (() => void), deps?: readonly unknown[]) => void;
  useRef: <T>(initial: T) => { current: T };
  useMemo: <T>(factory: () => T, deps: readonly unknown[]) => T;
  useCallback: <T extends (...args: never[]) => unknown>(fn: T, deps: readonly unknown[]) => T;
};

export type RelayEvent = Readonly<{
  id: string;
  pubkey: string;
  kind: number;
  created_at: number;
  content: string;
  tags: readonly (readonly string[])[];
}>;

export type RelayProfile = Readonly<{
  pubkey?: string;
  name?: string;
  displayName?: string;
  isAgent?: boolean;
  owner?: string;
}>;

export type RelayChannelSummary = Readonly<{
  id: string;
  name?: string;
  kind?: string;
  solo?: boolean;
  archived?: boolean;
  system?: boolean;
  lastMessageAt?: number;
}>;

export type RelaySession = Readonly<{
  viewer?: string;
  read(
    filters: readonly Record<string, unknown>[],
    options?: Readonly<{ signal?: AbortSignal }>,
  ): Promise<readonly RelayEvent[]>;
  profiles?: Readonly<{
    snapshot(): ReadonlyMap<string, RelayProfile>;
  }>;
  channels?: Readonly<{
    list(): Readonly<{
      status?: string;
      channels: readonly RelayChannelSummary[];
    }>;
    subscribeList?(
      listener: () => void,
      options?: Readonly<{ traffic?: boolean }>,
    ): () => void;
  }>;
  messages: Readonly<{
    send(
      channelId: string,
      content: string,
      mentions?: readonly string[],
    ): string | Promise<string>;
    reply(
      channelId: string,
      rootId: string,
      content: string,
      mentions?: readonly string[],
    ): string | Promise<string>;
    readonly threadTitleAttachments?: true;
    setThreadTitle?(
      message: Pick<ChannelMessageLike, "id">,
      claimed: boolean,
    ): Promise<string>;
  }>;
  outbox?: Readonly<{
    readonly turnFolderFallback?: true;
    sendWaiting?: (...args: readonly unknown[]) => string;
  }>;
}>;

export type RelaySnapshot =
  | Readonly<{ status: "ready"; session: RelaySession; scope?: string }>
  | Readonly<{ status: string; session?: RelaySession; scope?: string }>;

export type RelayService = Readonly<{
  snapshot(): RelaySnapshot;
  subscribe?(listener: () => void): () => void;
}>;

export type NavigationScope = Readonly<{
  viewer: string;
  communityOrigin: string;
}>;

export type FocusedConversation = Readonly<{
  scope: NavigationScope;
  channelId: string;
  threadId?: string;
  pane: "main" | "side";
}>;

export type ConversationFocusService = Readonly<{
  snapshot(): FocusedConversation | undefined;
  subscribe(listener: () => void): () => void;
}>;

export type NavigationService = Readonly<{
  snapshot(): Readonly<{
    entry?: Readonly<{
      target?: Readonly<{
        kind?: string;
        channelId?: string;
        threadId?: string;
        messageId?: string;
        scope?: NavigationScope;
      }>;
    }>;
  }>;
}>;

export type ComposerRecipient = Readonly<{
  pubkey: string;
  name: string;
}>;

export type ComposerToolProps = Readonly<{
  scope: string;
  channelId: string;
  threadRootId?: string;
  disabled: boolean;
  recipients: readonly ComposerRecipient[];
  audience?: Readonly<{
    recipients: readonly ComposerRecipient[];
    named: boolean;
  }>;
  insertText(text: string): boolean;
  focus?(): void;
}>;

export type ChannelMessageLike = Readonly<{
  id: string;
  channelId: string;
  threadRootId?: string;
  replyParentId?: string;
  channelBroadcast?: true;
  threadTitle?: true;
  threadTitleFromEdit?: true;
  modelUnavailable?: string;
  content: string;
  sourceContent?: string;
  authorId: string;
  createdAt: number;
}>;

export type MessageActionComponentProps = Readonly<{
  message: ChannelMessageLike;
  session: RelaySession;
  close(): void;
  openPopover?: (from: Element) => void;
}>;

export type SummaryAccessoryProps = Readonly<{
  scope?: string;
  channelId: string;
  threadRootId?: string;
  message?: ChannelMessageLike;
  messageLayout?: "timeline" | "thread" | "continuation";
}>;

export type ConversationService = Readonly<{
  readonly messageOpenActions?: true;
  readonly messageActionPopovers?: true;
  readonly summaryAccessories?: true;
  readonly attachmentSizes?: true;
  readonly sendTools?: true;
  registerTool(tool: Readonly<{
    id: string;
    title: string;
    order?: number;
    placement?: "send";
    component: (props: ComposerToolProps) => unknown;
  }>): void;
  registerMessageAction?(action: Readonly<{
    id: string;
    title: string;
    icon?: (props?: Readonly<{ pressed?: boolean }>) => unknown;
    placement?: "menu" | "toolbar";
    group?: "primary" | "share" | "more";
    order?: number;
    matches(message: ChannelMessageLike, session: RelaySession): boolean;
    pressed?: (message: ChannelMessageLike, session: RelaySession) => boolean;
    component: (props: MessageActionComponentProps) => unknown;
    popover?: Readonly<{
      title: string;
      component: (props: MessageActionComponentProps) => unknown;
    }>;
  }>): void;
  registerAccessory?(accessory: Readonly<{
    id: string;
    title: string;
    placement?: "composer" | "message" | "response" | "summary";
    order?: number;
    component: (props: SummaryAccessoryProps) => unknown;
  }>): void;
}>;

export type ShortcutBinding = Readonly<{
  key: string;
  mod?: boolean;
  ctrl?: boolean;
  shift?: boolean;
  alt?: boolean;
}>;

export type KeymapScopeHandler = (event: KeyboardEvent) => boolean | void;

export type ShortcutsService = Readonly<{
  register(shortcut: Readonly<{
    id: string;
    title: string;
    binding: ShortcutBinding | readonly ShortcutBinding[];
    order?: number;
    allowInEditable?: boolean;
    when?(): boolean;
    run(): void | Promise<void>;
  }>): void;
  /**
   * Buzz 1.0.19+ capture-phase scope stack. Note: Buzz skips plugin scopes while
   * any modal dialog (including QuickView) is open, so QuickView retains its own
   * window capture listener.
   */
  pushScope?(handler: KeymapScopeHandler): () => void;
}>;

export type ActivePane = "main" | "side" | "sidebar" | "other";

export type UiContextSnapshot = Readonly<{
  modalOpen: boolean;
  menuOpen: boolean;
  suggestionOpen: boolean;
  activePane: ActivePane;
}>;

export type UiContextService = Readonly<{
  snapshot(): UiContextSnapshot;
  subscribe(listener: () => void): () => void;
}>;

export type CommandsService = Readonly<{
  run(id: string): boolean;
  canRun(id: string): boolean;
  ids(): readonly string[];
}>;

export type QuickViewProps = Readonly<{
  close(): void;
}>;

export type PagesService = Readonly<{
  registerQuickView?(view: Readonly<{
    id: string;
    title: string;
    component: (props: QuickViewProps) => unknown;
  }>): void;
  openQuickView?(id: string): void;
}>;

export type PluginToastOptions = Readonly<{
  message: string;
  tone?: "info" | "success" | "error";
  action?: Readonly<{ label: string; onClick: () => void }>;
  duration?: number;
}>;

export type PluginUiService = Readonly<{
  Badge?: (props: Readonly<{
    children?: unknown;
    tone?: "neutral" | "success" | "warning" | "danger";
  }>) => unknown;
  Button?: (props: Readonly<{
    children?: unknown;
    variant?: "prominent" | "subtle" | "ghost" | "destructive" | "outline-subtle";
    size?: "xs" | "sm" | "md";
    shape?: "capsule" | "control";
    onClick?: (event: MouseEvent) => void;
    title?: string;
    "aria-label"?: string;
  }>) => unknown;
  toast?: (options: PluginToastOptions) => (() => void) | undefined;
}>;

export type HostService = Readonly<{
  writeClipboardText?(text: string): Promise<void>;
}>;

export type BuzzContext = Readonly<{
  react: ReactLike;
  relay: RelayService;
  conversation: ConversationService;
  shortcuts: ShortcutsService;
  pages: PagesService;
  navigation?: NavigationService;
  host?: HostService;
  effect(callback: () => void | (() => void)): void;
  reflect: Readonly<{
    get(name: "conversationFocus"): ConversationFocusService | undefined;
    get(name: "navigation"): NavigationService | undefined;
    get(name: "host"): HostService | undefined;
    get(name: "ui"): PluginUiService | undefined;
    get(name: "commands"): CommandsService | undefined;
    get(name: "uiContext"): UiContextService | undefined;
    get(name: string): unknown;
  }>;
}>;
