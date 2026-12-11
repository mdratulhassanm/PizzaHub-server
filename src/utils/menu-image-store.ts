import sharp from "sharp";
import { Binary, ObjectId } from "mongodb";

import { client } from "../config/db.js";
import { env } from "../config/env.js";

interface StoredImage {
  _id: ObjectId;
  contentType: string;
  data: Binary;
  createdAt: Date;
}

function collection() {
  return client
    .db(env.DB_NAME)
    .collection<StoredImage>("menuImages");
}

export async function saveMenuImage(
  input: Buffer
): Promise<{ id: string; url: string }> {
  const output = await sharp(input, {
    limitInputPixels: 40000000,
    failOn: "error",
  })
    .rotate()
    .resize({
      width: 1200,
      height: 1200,
      fit: "inside",
      withoutEnlargement: true,
    })
    .webp({
      quality: 78,
      effort: 4,
    })
    .toBuffer();

  if (output.length > 3 * 1024 * 1024) {
    throw new Error(
      "Processed image exceeds 3 MB."
    );
  }

  const id = new ObjectId();

  await collection().insertOne({
    _id: id,
    contentType: "image/webp",
    data: new Binary(output),
    createdAt: new Date(),
  });

  const url = new URL(
    "/api/menu/images/" + id.toHexString(),
    env.BETTER_AUTH_URL
  ).toString();

  return {
    id: id.toHexString(),
    url,
  };
}

export async function loadMenuImage(
  id: string
): Promise<Buffer | null> {
  if (!ObjectId.isValid(id)) {
    return null;
  }

  const image = await collection().findOne({
    _id: new ObjectId(id),
  });

  if (!image) {
    return null;
  }

  return Buffer.from(image.data.value());
}

export async function removeMenuImage(
  id: string
): Promise<void> {
  if (!ObjectId.isValid(id)) return;

  await collection().deleteOne({
    _id: new ObjectId(id),
  });
}
