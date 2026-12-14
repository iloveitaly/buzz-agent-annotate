// Minimal structural types for Buzz 1.0.14 plugin services (no runtime imports).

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
  content: string;
  sourceContent?: string;
  authorId: string;
  createdAt: number;
}>;

export type MessageActionComponentProps = Readonly<{
  message: ChannelMessageLike;
  session: RelaySession;
  close(): void;
}>;

export type SummaryAccessoryProps = Readonly<{
  scope?: string;
  channelId: string;
  threadRootId?: string;
  message?: ChannelMessageLike;
  messageLayout?: "timeline" | "thread" | "continuation";
}>;

export type ConversationService = Readonly<{
  readonly summaryAccessories?: true;
  registerTool(tool: Readonly<{
    id: string;
    title: string;
    order?: number;
    component: (props: ComposerToolProps) => unknown;
  }>): void;
  registerMessageAction?(action: Readonly<{
    id: string;
    title: string;
    icon?: () => unknown;
    placement?: "menu" | "toolbar";
    group?: "primary" | "share" | "more";
    order?: number;
    matches(message: ChannelMessageLike, session: RelaySession): boolean;
    component: (props: MessageActionComponentProps) => unknown;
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
    get(name: string): unknown;
  }>;
}>;
