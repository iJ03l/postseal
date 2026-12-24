export class PostsealError extends Error {
    code;
    constructor(code, message) {
        super(message);
        this.name = "PostsealError";
        this.code = code;
    }
}
