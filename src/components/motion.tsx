import * as React from "react"

type MotionListener<T> = (value: T) => void
type SpringOptions = {
    stiffness: number
    damping: number
    mass: number
    restDelta: number
    restSpeed: number
}
type AnimationOptions = {
    duration: number
    ease: number[] | "easeOut"
    onComplete?: () => void
}

export class MotionValue<T> {
    private listeners = new Set<MotionListener<T>>()

    constructor(private value: T) {}

    get() {
        return this.value
    }

    set(value: T) {
        if (Object.is(this.value, value)) return
        this.value = value
        this.listeners.forEach((listener) => listener(value))
    }

    jump(value: T) {
        this.set(value)
    }

    on(event: "change", listener: MotionListener<T>) {
        this.listeners.add(listener)
        return () => {
            this.listeners.delete(listener)
        }
    }
}

export function useMotionValue<T>(initial: T) {
    const [value] = React.useState(() => new MotionValue(initial))
    return value
}

export function useSpring(
    source: MotionValue<number>,
    options: SpringOptions
) {
    const spring = useMotionValue(source.get())
    const { stiffness, damping, mass, restDelta, restSpeed } = options

    React.useEffect(() => {
        let frame = 0
        let previousTime = 0
        let velocity = 0
        let target = source.get()
        const stop = () => {
            cancelAnimationFrame(frame)
            frame = 0
            previousTime = 0
        }
        const tick = (now: number) => {
            const delta = Math.min(previousTime ? (now - previousTime) / 1000 : 0, 0.05)
            previousTime = now
            const substeps = Math.max(1, Math.ceil(delta * 120))
            const step = delta / substeps
            let next = spring.get()
            for (let index = 0; index < substeps; index++) {
                const acceleration =
                    ((target - next) * stiffness - velocity * damping) / mass
                velocity += acceleration * step
                next += velocity * step
            }
            if (
                Math.abs(target - next) <= restDelta &&
                Math.abs(velocity) <= restSpeed
            ) {
                spring.set(target)
                velocity = 0
                stop()
                return
            }
            spring.set(next)
            frame = requestAnimationFrame(tick)
        }
        const update = (next: number) => {
            target = next
            if (!frame) frame = requestAnimationFrame(tick)
        }
        const unsubscribe = source.on("change", update)
        update(source.get())
        return () => {
            unsubscribe()
            stop()
        }
    }, [damping, mass, restDelta, restSpeed, source, spring, stiffness])

    return spring
}

export function useReducedMotion() {
    const [reduced, setReduced] = React.useState(false)

    React.useEffect(() => {
        const preference = window.matchMedia(
            "(prefers-reduced-motion: reduce)"
        )
        const update = () => setReduced(preference.matches)
        update()
        preference.addEventListener("change", update)
        return () => preference.removeEventListener("change", update)
    }, [])

    return reduced
}

function cubicBezier(x: number, x1: number, y1: number, x2: number, y2: number) {
    const curve = (t: number, a: number, b: number) =>
        3 * (1 - t) ** 2 * t * a + 3 * (1 - t) * t ** 2 * b + t ** 3
    let low = 0
    let high = 1
    for (let iteration = 0; iteration < 16; iteration++) {
        const middle = (low + high) / 2
        if (curve(middle, x1, x2) < x) low = middle
        else high = middle
    }
    return curve((low + high) / 2, y1, y2)
}

export function animate(
    value: MotionValue<number>,
    target: number,
    options: AnimationOptions
) {
    let frame = 0
    const from = value.get()
    const start = performance.now()
    const tick = (now: number) => {
        const progress = Math.min(1, (now - start) / (options.duration * 1000))
        const eased =
            options.ease === "easeOut"
                ? cubicBezier(progress, 0, 0, 0.58, 1)
                : cubicBezier(progress, ...options.ease as [number, number, number, number])
        value.set(from + (target - from) * eased)
        if (progress === 1) {
            frame = 0
            options.onComplete?.()
        } else frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)

    return {
        stop() {
            cancelAnimationFrame(frame)
        },
    }
}

export type MotionStyle = Omit<
    React.CSSProperties,
    "opacity" | "visibility" | "x" | "y"
> & {
    x?: number | MotionValue<number>
    y?: number | MotionValue<number>
    opacity?: number | MotionValue<number>
    visibility?: React.CSSProperties["visibility"] | MotionValue<"visible" | "hidden">
}

function styleWithoutMotionValues(style: MotionStyle = {}) {
    const { x: _x, y: _y, opacity: _opacity, visibility: _visibility, ...rest } =
        style
    return rest
}

function bindMotionStyle(element: HTMLElement | SVGElement, style: MotionStyle = {}) {
    const cleanups: (() => void)[] = []
    const apply = <T,>(
        value: T | MotionValue<T>,
        update: (next: T) => void
    ) => {
        if (value instanceof MotionValue) {
            update(value.get())
            cleanups.push(value.on("change", update))
        } else if (value !== undefined) update(value)
    }
    if (style.x !== undefined || style.y !== undefined) {
        const updateTransform = () => {
            const x = style.x instanceof MotionValue ? style.x.get() : style.x ?? 0
            const y = style.y instanceof MotionValue ? style.y.get() : style.y ?? 0
            ;(element as HTMLElement).style.transform =
                `translate3d(${x}px, ${y}px, 0)`
        }
        updateTransform()
        if (style.x instanceof MotionValue)
            cleanups.push(style.x.on("change", updateTransform))
        if (style.y instanceof MotionValue)
            cleanups.push(style.y.on("change", updateTransform))
    }
    apply(style.opacity, (value) => {
        ;(element as HTMLElement).style.opacity = String(value)
    })
    apply(style.visibility, (value) => {
        ;(element as HTMLElement).style.visibility = value
    })
    return () => cleanups.forEach((cleanup) => cleanup())
}

type MotionDivProps = Omit<
    React.HTMLAttributes<HTMLDivElement>,
    "style"
> & { style?: MotionStyle; initial?: boolean }

const MotionDiv = React.forwardRef<HTMLDivElement, MotionDivProps>(
    ({ style, initial: _initial, ...props }, forwardedRef) => {
        const elementRef = React.useRef<HTMLDivElement>(null)
        React.useImperativeHandle(forwardedRef, () => elementRef.current!)
        React.useLayoutEffect(() => {
            const element = elementRef.current
            if (!element) return
            return bindMotionStyle(element, style)
        }, [style])
        return (
            <div
                {...props}
                ref={elementRef}
                style={styleWithoutMotionValues(style)}
            />
        )
    }
)
MotionDiv.displayName = "MotionDiv"

type MotionSpanProps = Omit<
    React.HTMLAttributes<HTMLSpanElement>,
    "style"
> & { style?: MotionStyle; initial?: boolean }

const MotionSpan = React.forwardRef<HTMLSpanElement, MotionSpanProps>(
    ({ style, initial: _initial, ...props }, forwardedRef) => {
        const elementRef = React.useRef<HTMLSpanElement>(null)
        React.useImperativeHandle(forwardedRef, () => elementRef.current!)
        React.useLayoutEffect(() => {
            const element = elementRef.current
            if (!element) return
            return bindMotionStyle(element, style)
        }, [style])
        return (
            <span
                {...props}
                ref={elementRef}
                style={styleWithoutMotionValues(style)}
            />
        )
    }
)
MotionSpan.displayName = "MotionSpan"

type MotionCircleProps = Omit<
    React.SVGProps<SVGCircleElement>,
    "cx" | "cy" | "style"
> & {
    cx?: number | MotionValue<number>
    cy?: number | MotionValue<number>
    style?: MotionStyle
    initial?: boolean
}

const MotionCircle = React.forwardRef<SVGCircleElement, MotionCircleProps>(
    ({ cx, cy, style, initial: _initial, ...props }, forwardedRef) => {
        const elementRef = React.useRef<SVGCircleElement>(null)
        React.useImperativeHandle(forwardedRef, () => elementRef.current!)
        React.useLayoutEffect(() => {
            const element = elementRef.current
            if (!element) return
            const cleanups = [
                bindMotionStyle(element, style),
                ...[
                    [cx, "cx"],
                    [cy, "cy"],
                ].flatMap(([value, name]) => {
                    if (value instanceof MotionValue) {
                        const update = (next: number) =>
                            element.setAttribute(name as string, String(next))
                        update(value.get())
                        return [value.on("change", update)]
                    }
                    if (value !== undefined)
                        element.setAttribute(name as string, String(value))
                    return []
                }),
            ]
            return () => cleanups.forEach((cleanup) => cleanup())
        }, [cx, cy, style])
        return (
            <circle
                {...props}
                ref={elementRef}
                style={styleWithoutMotionValues(style)}
            />
        )
    }
)
MotionCircle.displayName = "MotionCircle"

export const motion = {
    div: MotionDiv,
    span: MotionSpan,
    circle: MotionCircle,
}
