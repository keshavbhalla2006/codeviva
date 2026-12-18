import java.util.Scanner;

public class Stack {
    private int[] data = new int[10];
    private int top = -1;

    public void push(int x) {
        if (top == data.length - 1) {
            int[] bigger = new int[data.length * 2];
            System.arraycopy(data, 0, bigger, 0, data.length);
            data = bigger;
        }
        data[++top] = x;
    }

    public int pop() {
        if (top == -1) throw new RuntimeException("empty");
        return data[top--];
    }

    public static void main(String[] args) {
        Scanner sc = new Scanner(System.in);
        Stack s = new Stack();
        while (sc.hasNextInt()) s.push(sc.nextInt());
        while (s.top != -1) System.out.println(s.pop());
    }
}