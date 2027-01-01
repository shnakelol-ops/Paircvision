// Stand-in for the PDF file writer only. Page drawing is the app's own code.
export default class {
  internal = { pageSize: { getWidth: () => 297, getHeight: () => 210 } };
  addImage() {} addPage() {} save() {} setPage() {} setFillColor() {} rect() {} link() {} setProperties() {}
  output() { return new Blob(); } getNumberOfPages() { return 1; }
}
