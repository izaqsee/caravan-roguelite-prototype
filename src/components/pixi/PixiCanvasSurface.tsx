"use client";

import { useEffect, useRef, useState } from "react";
import type { Application } from "pixi.js";
import { Application as PixiApplication } from "pixi.js";

interface PixiCanvasSurfaceProps {
  className?: string;
  drawScene: (app: Application) => void;
  onReady?: (args: { app: Application; host: HTMLDivElement; redraw: () => void }) => void | (() => void);
  testId: string;
}

export function PixiCanvasSurface({ className = "h-full w-full", drawScene, onReady, testId }: PixiCanvasSurfaceProps) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const appRef = useRef<Application | null>(null);
  const drawSceneRef = useRef(drawScene);
  const onReadyRef = useRef(onReady);
  const [readyVersion, setReadyVersion] = useState(0);

  useEffect(() => {
    drawSceneRef.current = drawScene;
  }, [drawScene]);

  useEffect(() => {
    onReadyRef.current = onReady;
  }, [onReady]);

  useEffect(() => {
    let disposed = false;
    let observer: ResizeObserver | null = null;

    const init = async () => {
      if (!hostRef.current) {
        return;
      }

      const app = new PixiApplication();
      await app.init({
        resizeTo: hostRef.current,
        antialias: true,
        backgroundAlpha: 0,
        autoDensity: true,
        resolution: Math.min(window.devicePixelRatio || 1, 2),
      });

      if (disposed) {
        app.destroy(true, { children: true });
        return;
      }

      app.canvas.style.width = "100%";
      app.canvas.style.height = "100%";
      hostRef.current.innerHTML = "";
      hostRef.current.appendChild(app.canvas);
      appRef.current = app;

      const redraw = () => {
        if (!appRef.current) {
          return;
        }
        window.requestAnimationFrame(() => {
          if (appRef.current) {
            drawSceneRef.current(appRef.current);
          }
        });
      };

      redraw();
      window.addEventListener("resize", redraw);
      observer = new ResizeObserver(redraw);
      observer.observe(hostRef.current);

      (app as Application & { __redraw?: () => void }).__redraw = redraw;
      setReadyVersion((current) => current + 1);
    };

    void init();

    return () => {
      disposed = true;
      observer?.disconnect();
      const app = appRef.current as (Application & { __redraw?: () => void }) | null;
      if (app?.__redraw) {
        window.removeEventListener("resize", app.__redraw);
      }
      appRef.current?.destroy(true, { children: true });
      appRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (!appRef.current) {
      return;
    }
    drawSceneRef.current(appRef.current);
  }, [drawScene]);

  useEffect(() => {
    const app = appRef.current as (Application & { __redraw?: () => void }) | null;
    const host = hostRef.current;
    if (!app || !host || !onReadyRef.current || !app.__redraw) {
      return;
    }
    return onReadyRef.current({ app, host, redraw: app.__redraw });
  }, [drawScene, onReady, readyVersion]);

  return <div ref={hostRef} className={className} data-testid={testId} />;
}
