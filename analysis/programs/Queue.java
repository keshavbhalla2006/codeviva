public class Queue {
    private final int[] items;
    private int head = 0;
    private int size = 0;

    public Queue(int capacity) {
        items = new int[capacity];
    }

    public boolean enqueue(int x) {
        if (size == items.length) return false;
        items[(head + size) % items.length] = x;
        size++;
        return true;
    }

    public int dequeue() {
        if (size == 0) throw new IllegalStateException("queue is empty");
        int x = items[head];
        head = (head + 1) % items.length;
        size--;
        return x;
    }

    public boolean isEmpty() {
        return size == 0;
    }
}