import {
  createComponent,
  createContext,
  getOwner,
  onCleanup,
  useContext,
  type Owner,
} from "solid-js"
import { TigaError } from "./errors.ts"
import { eventNames } from "./event-names.ts"
import type { TigaElement } from "./jsx.ts"

// Plugins: code that runs for every element in a subtree, as Threlte's
// injectPlugin does. A plugin can own props (the renderer then never writes
// them to the three object), see the object when it is built or swapped, and
// clean up when the element is disposed.
//
// Scope comes from <Plugins use={[...]}>, read once per element in
// createElement and kept on the node. While no <Plugins> is mounted anywhere,
// the renderer does no plugin work at all (see pluginScopes).

/** What a plugin sees of one element. */
export interface PluginNode {
  /** The JSX tag: "mesh", or a <T> tag. */
  readonly tag: string
  /** The three object. Changes when `args` rebuild it or a <primitive> gets another object. */
  readonly object: unknown
  /** Every prop as last applied, the plugin's own included. */
  readonly props: Readonly<Record<string, unknown>>
  /**
   * Where the element is written: "file:line:column:hash", added by
   * `tiga({ editor: true })` in dev. Undefined otherwise.
   */
  readonly source: string | undefined
  /**
   * The list the element is written in, such as `"<For>"` or `".map()"`: one
   * line of code that draws an object per item. Added with `source` by
   * `tiga({ editor: true })` in dev. Undefined outside a list.
   */
  readonly list: string | undefined
  /**
   * The component that wrote the element, such as `"<Box>"`. Solid names
   * owners in dev only, so this is undefined in production.
   */
  readonly component: string | undefined
  /**
   * Tell Tiga something visible changed outside a prop write, so demand mode
   * draws a frame. Call it after moving the object yourself.
   */
  changed(): void
}

/** What setup() returns: the plugin's hooks for one element. */
export interface PluginHooks {
  /** One of the plugin's own props was set. `undefined` when it was removed. */
  prop?(name: string, value: unknown): void
  /** The element's object was replaced (new `args`, a new <primitive object>). */
  object?(next: unknown, previous: unknown): void
  /**
   * Something about the element changed: any prop (`prop` names it), the
   * element went into a parent or came out of one, or a plugin called
   * `changed()`. Moving the object in useFrame is not a change Tiga sees.
   * A `node.changed()` call made inside this hook is not heard again.
   */
  change?(change: "prop" | "insert" | "remove" | "plugin", prop: string | undefined): void
  /** The element was disposed. A held element inserted again runs setup() anew. */
  cleanup?(): void
}

export interface TigaPlugin {
  /** For error messages. */
  name: string
  /** Props this plugin owns. Tiga never writes them to the three object. */
  props?: readonly string[]
  /**
   * Runs once per element under <Plugins>, after its object is built and
   * before its props are applied, under the component that created it
   * (useThree() works). Return the hooks for this element, or nothing.
   * Effects and onCleanup made here end when the element is disposed (or
   * when that component is, if sooner), so each setup starts clean.
   */
  setup?(node: PluginNode): PluginHooks | void
}

/** The plugins in effect under one <Plugins>, the outer ones included. */
export interface PluginScope {
  plugins: readonly TigaPlugin[]
  /** Prop name to the plugin that owns it. */
  owners: ReadonlyMap<string, TigaPlugin>
}

/** The prop `tiga({ editor: true })` adds to each element in dev: where it is written. */
export const SOURCE_PROP = "__tigaSource"

/** The prop `tiga({ editor: true })` adds to an element written inside a list callback. */
export const LIST_PROP = "__tigaList"

const reserved = new Set<string>([
  SOURCE_PROP,
  LIST_PROP,
  "args",
  "attach",
  "dispose",
  "ref",
  "children",
  "object",
  ...eventNames,
])

/** A prop Tiga acts on itself, such as `args` or `onClick`: three holds no value for it. */
export const isReserved = (prop: string): boolean => reserved.has(prop)

const PluginContext = createContext<PluginScope | undefined>(undefined)

/**
 * How many <Plugins> are mounted. While it is 0 the renderer skips every
 * plugin check, so apps without plugins pay nothing.
 */
export let pluginScopes: number = 0

/** The scope for an element being created now, and the owner its setup runs under. */
export function currentScope(): { scope: PluginScope; owner: Owner | null } | undefined {
  let scope: PluginScope | undefined
  try {
    scope = useContext(PluginContext)
  } catch {
    return undefined
  }
  return scope && scope.plugins.length > 0 ? { scope, owner: getOwner() } : undefined
}

function scopeOf(parent: PluginScope | undefined, added: readonly TigaPlugin[]): PluginScope {
  const plugins = [...(parent?.plugins ?? [])]
  const owners = new Map(parent?.owners)
  for (const plugin of added) {
    if (plugins.includes(plugin)) continue
    for (const prop of plugin.props ?? []) {
      if (reserved.has(prop)) {
        throw new TigaError(
          "TIGA_E021",
          `plugin "${plugin.name}" claims ${prop}, which Tiga reserves`,
        )
      }
      const owner = owners.get(prop)
      if (owner) {
        throw new TigaError(
          "TIGA_E021",
          `plugins "${owner.name}" and "${plugin.name}" both claim ${prop}`,
        )
      }
      owners.set(prop, plugin)
    }
    plugins.push(plugin)
  }
  return { plugins, owners }
}

/**
 * Run `use` for every Tiga element inside, nested <Plugins> included.
 *
 *     <Plugins use={[physics]}>
 *       <mesh rigidBody="dynamic">…</mesh>
 *     </Plugins>
 */
export function Plugins(props: {
  use: readonly TigaPlugin[]
  children?: TigaElement
}): TigaElement {
  let parent: PluginScope | undefined
  try {
    parent = useContext(PluginContext)
  } catch {
    parent = undefined
  }
  const scope = scopeOf(parent, props.use)
  pluginScopes++
  onCleanup(() => pluginScopes--)
  return createComponent(PluginContext, {
    value: scope,
    get children() {
      return props.children
    },
  }) as unknown as TigaElement
}
