import { useState, useEffect, memo } from "react";
import { getCachedImageBlobUrl } from "@/lib/offlineDB";
import { useOnlineStatus } from "@/hooks/useOnlineStatus";

/**
 * SmartImage — displays images with offline support.
 * If offline and image is cached in IndexedDB, shows blob URL.
 * If online, shows original URL.
 * Falls back to fallback element if image fails to load.
 */
const SmartImage = memo(function SmartImage({ src, alt = "", className = "", fallback: Fallback = null, ...props }) {
  const [imgSrc, setImgSrc] = useState(src);
  const [failed, setFailed] = useState(false);
  const { isOnline } = useOnlineStatus();

  useEffect(() => {
    let active = true;
    let createdBlobUrl = null;
    setImgSrc(src);
    setFailed(false);

    // If offline, try to get cached version
    if (!isOnline && src) {
      getCachedImageBlobUrl(src).then((blobUrl) => {
        if (!blobUrl) return;
        if (!active) {
          try { URL.revokeObjectURL(blobUrl); } catch {}
          return;
        }
        createdBlobUrl = blobUrl;
        setImgSrc(blobUrl);
      });
    }

    return () => {
      active = false;
      if (createdBlobUrl) {
        try { URL.revokeObjectURL(createdBlobUrl); } catch {}
      }
    };
  }, [src, isOnline]);

  if (failed || !imgSrc) {
    return Fallback ? <Fallback /> : null;
  }

  return (
    <img
      src={imgSrc}
      alt={alt}
      loading="lazy"
      decoding="async"
      className={className}
      onError={() => {
        if (src && imgSrc === src) {
          getCachedImageBlobUrl(src)
            .then((blobUrl) => {
              if (blobUrl) {
                setImgSrc(blobUrl);
              } else {
                setFailed(true);
              }
            })
            .catch(() => setFailed(true));
          return;
        }
        setFailed(true);
      }}
      {...props}
    />
  );
});

export default SmartImage;