import { NextRequest, NextResponse } from "next/server";
import prisma from "@lib/prisma/prismaClient";
import { getAuthorizedSessionUser } from "@lib/auth/getAuthorizedSessionUser";
import { NoteBodySchema } from "@lib/validation/noteSchemas";
import { isUuid } from "@lib/validation/uuidSchemas";

export async function PUT(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const user = await getAuthorizedSessionUser();

    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { id: rawId } = await params;
    if (!isUuid(rawId)) {
      return NextResponse.json({ error: "Invalid id" }, { status: 400 });
    }
    const noteId = rawId;

    const parsed = NoteBodySchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Title and content are required" },
        { status: 400 }
      );
    }

    // Verify the note belongs to the user
    const existingNote = await prisma.note.findFirst({
      where: {
        id: noteId,
        userId: user.id,
      },
    });

    if (!existingNote) {
      return NextResponse.json({ error: "Note not found" }, { status: 404 });
    }

    const updatedNote = await prisma.note.update({
      where: { id: noteId, userId: user.id },
      data: {
        title: parsed.data.title,
        content: parsed.data.content,
      },
    });

    return NextResponse.json({ note: updatedNote });
  } catch (error) {
    console.error("Error updating note:", error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 }
    );
  }
}

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const user = await getAuthorizedSessionUser();

    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { id: rawId } = await params;
    if (!isUuid(rawId)) {
      return NextResponse.json({ error: "Invalid id" }, { status: 400 });
    }
    const noteId = rawId;

    // Verify the note belongs to the user
    const existingNote = await prisma.note.findFirst({
      where: {
        id: noteId,
        userId: user.id,
      },
    });

    if (!existingNote) {
      return NextResponse.json({ error: "Note not found" }, { status: 404 });
    }

    await prisma.note.delete({
      where: { id: noteId, userId: user.id },
    });

    return NextResponse.json({ message: "Note deleted successfully" });
  } catch (error) {
    console.error("Error deleting note:", error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 }
    );
  }
}