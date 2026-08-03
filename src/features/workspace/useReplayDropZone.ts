import { useCallback, useRef, useState } from "react";

export function useReplayDropZone(onFiles: (files: File[]) => void) {
  const dragDepthRef = useRef(0);
  const [dragging, setDragging] = useState(false);

  const onDragEnter = useCallback((event: React.DragEvent) => {
    event.preventDefault();
    dragDepthRef.current += 1;
    setDragging(true);
  }, []);

  const onDragLeave = useCallback((event: React.DragEvent) => {
    event.preventDefault();
    dragDepthRef.current -= 1;
    if (dragDepthRef.current <= 0) setDragging(false);
  }, []);

  const onDragOver = useCallback((event: React.DragEvent) => {
    event.preventDefault();
  }, []);

  const onDrop = useCallback(
    (event: React.DragEvent) => {
      event.preventDefault();
      dragDepthRef.current = 0;
      setDragging(false);
      onFiles([...event.dataTransfer.files]);
    },
    [onFiles],
  );

  return {
    dragging,
    rootProps: { onDragEnter, onDragLeave, onDragOver, onDrop },
  };
}
