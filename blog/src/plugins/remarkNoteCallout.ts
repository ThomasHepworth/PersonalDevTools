type NoteNode = {
  type: string;
  children?: NoteNode[];
  value?: string;
  data?: {
    hName?: string;
    hProperties?: Record<string, unknown>;
  };
};

const noteMarker = /^\[!NOTE\]\s*/i;

const remarkNoteCallout = () => (tree: NoteNode) => {
  const visit = (node: NoteNode): void => {
    if (
      node.type === "blockquote" &&
      node.children?.[0]?.type === "paragraph"
    ) {
      const paragraph = node.children[0];
      const markerText = paragraph.children?.[0];

      if (
        markerText?.type === "text" &&
        markerText.value &&
        noteMarker.test(markerText.value)
      ) {
        markerText.value = markerText.value.replace(noteMarker, "");
        if (!markerText.value) {
          paragraph.children?.shift();
          if (!paragraph.children?.length) node.children.shift();
        }

        const first = node.children[0];
        const title =
          first?.type === "paragraph" &&
          first.children?.length === 1 &&
          first.children[0].type === "strong"
            ? first.children[0].children
            : undefined;
        if (title) node.children.shift();

        node.children.unshift({
          type: "paragraph",
          data: {
            hName: "div",
            hProperties: { className: ["note-callout__label"] },
          },
          children: title ?? [{ type: "text", value: "Note" }],
        });

        node.data = {
          ...node.data,
          hName: "aside",
          hProperties: {
            className: ["note-callout"],
            role: "note",
          },
        };
      }
    }

    node.children?.forEach(visit);
  };

  visit(tree);
};

export default remarkNoteCallout;
