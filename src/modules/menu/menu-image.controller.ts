import type {
  Request,
  Response
} from "express";

import {
  loadMenuImage
} from "../../utils/menu-image-store.js";

export async function getMenuImageController(
  req: Request,
  res: Response
): Promise<void> {
  try {
    const id = req.params.id as string;

    const image = await loadMenuImage(id);

    if (!image) {
      res.status(404).json({
        success: false,
        message: "Image not found.",
      });
      return;
    }

    res.setHeader(
      "Content-Type",
      "image/webp"
    );

    res.setHeader(
      "Cache-Control",
      "public, max-age=31536000, immutable"
    );

    res.status(200).send(image);
  } catch (error) {
    console.error("Image retrieval error:", error);

    res.status(500).json({
      success: false,
      message: "Unable to load image.",
    });
  }
}
